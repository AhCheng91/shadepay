// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @notice The slice of the ERC-7984 confidential token (Zama cUSDCMock on BSC Testnet)
///         that ShadePay uses for custody and payouts.
/// @dev Signatures match the deployed cUSDCMock implementation:
///      `confidentialTransfer(address,bytes32)`,
///      `confidentialTransferFrom(address,address,bytes32)`.
interface IConfidentialERC20 {
    function confidentialTransfer(address to, euint64 amount) external returns (euint64);

    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64);

    function confidentialBalanceOf(address account) external view returns (euint64);
}

/// @title ShadePay — Confidential Payroll & Selective Income Proofs (Zama FHEVM)
/// @notice One ShadePay instance belongs to one employer. Salaries are encrypted end-to-end as
///         `euint64` (token base units, e.g. 6-decimals USDC) and funded with a real ERC-7984
///         confidential token (cUSDCMock on BSC Testnet). The chain only ever sees handles.
///
///         What is encrypted and who can decrypt it:
///         - Employee salary for (period, employee): employee (own record) and employer only.
///         - Period funded budget (`funded`) and amount actually paid out (`paid`): employer only.
///         - Period total payroll (`totalSalary`): employer, and any auditor the employer grants
///           via {grantAuditorAccess} — this is the ONLY data an auditor can decrypt.
///         - Income threshold proof result (`ebool`): publicly decryptable by design, 1 bit per proof.
///
///         ACL note: FHEVM ACL permissions are NOT revocable. `grantAuditorAccess` permanently grants
///         the auditor read access to that period's total handle, and once called the period is locked
///         (no new salaries) so the disclosed total stays final. Each period has its own handles, so
///         "withdrawing" disclosure for future periods is simply not granting them. A brand new auditor
///         added to an already locked period only receives the same, final total handle.
contract ShadePay is ZamaMultiChainConfig {
    /// @notice One payroll period (the employer chooses ids, e.g. 202612 for Dec 2026).
    struct Period {
        euint64 funded; // encrypted total budget deposited for this period
        euint64 paid; // encrypted total amount actually transferred to employees
        euint64 totalSalary; // encrypted sum of every employee salary set in this period
        uint32 employeeCount;
        bool locked; // true once an auditor has been granted access (salary list frozen)
        address[] auditors; // auditors granted access to this period's total
        mapping(address => bool) isAuditor;
    }

    /// @notice Encrypted salary record per (period, employee).
    struct EmployeeSalary {
        euint64 amount;
        bool exists;
        bool paid;
    }

    /// @notice A selective income threshold proof (1-bit public result for one period/threshold).
    struct IncomeProof {
        address employee;
        uint256 period;
        uint64 threshold;
        ebool result; // publicly decryptable: salary >= threshold
        uint64 requestedAt;
        bool finalized;
        bool verified;
    }

    /// @notice The employer that owns this payroll instance.
    address public immutable employer;

    /// @notice Confidential token used for custody and payouts (cUSDCMock on BSC Testnet).
    IConfidentialERC20 public immutable token;

    mapping(uint256 => Period) private _periods;
    mapping(uint256 => mapping(address => EmployeeSalary)) private _salaries;
    mapping(uint256 => address[]) private _employees;
    mapping(uint256 => IncomeProof) private _proofs;

    /// @notice Number of income proofs requested so far (also the id of the latest proof).
    uint256 public proofCount;

    event PayrollFunded(uint256 indexed period, address indexed employer, euint64 amount);
    event SalarySet(uint256 indexed period, address indexed employee, euint64 salary);
    event SalaryPaid(uint256 indexed period, address indexed employee, euint64 amount);
    event IncomeProofRequested(
        uint256 indexed proofId,
        address indexed employee,
        uint256 indexed period,
        uint64 threshold,
        ebool result
    );
    event IncomeProofFinalized(uint256 indexed proofId, bool result);
    event AuditorAccessGranted(uint256 indexed period, address indexed auditor, euint64 periodTotal);

    error NotEmployer();
    error ZeroAddress();
    error SalaryAlreadySet();
    error NoSalary();
    error SalaryAlreadyPaid();
    error PeriodLocked();
    error ProofNotFound();
    error ProofAlreadyFinalized();

    modifier onlyEmployer() {
        if (msg.sender != employer) revert NotEmployer();
        _;
    }

    constructor(address confidentialToken) {
        if (confidentialToken == address(0)) revert ZeroAddress();
        employer = msg.sender;
        token = IConfidentialERC20(confidentialToken);
    }

    // ---------------------------------------------------------------------
    // Employer: fund, configure, pay
    // ---------------------------------------------------------------------

    /// @notice Deposit an encrypted amount of the confidential token into this period's budget.
    /// @dev The employer must first call `token.setOperator(address(shadePay), until)` on the
    ///      confidential token so ShadePay can pull the funds with `confidentialTransferFrom`.
    ///      Per ERC-7984, an underfunded transfer moves an encrypted zero instead of reverting;
    ///      we therefore credit strictly the amount returned by the token (`moved`).
    function fundPayroll(
        uint256 period,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external onlyEmployer returns (euint64 moved) {
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);

        // Let the token contract compute on this freshly imported handle in this transaction.
        FHE.allowTransient(amount, address(token));
        moved = token.confidentialTransferFrom(msg.sender, address(this), amount);

        Period storage p = _periods[period];
        p.funded = FHE.isInitialized(p.funded) ? FHE.add(p.funded, moved) : moved;
        FHE.allowThis(p.funded);
        FHE.allow(p.funded, employer);

        emit PayrollFunded(period, employer, moved);
    }

    /// @notice Record an encrypted monthly salary for `employee` in `period`.
    /// @dev Only the employee and the employer can decrypt this salary handle. The period total is
    ///      updated homomorphically; no plaintext salary ever touches the chain.
    function setSalary(
        uint256 period,
        address employee,
        externalEuint64 encryptedSalary,
        bytes calldata inputProof
    ) external onlyEmployer {
        if (employee == address(0) || employee == address(this)) revert ZeroAddress();

        Period storage p = _periods[period];
        if (p.locked) revert PeriodLocked();

        EmployeeSalary storage s = _salaries[period][employee];
        if (s.exists) revert SalaryAlreadySet();

        euint64 salary = FHE.fromExternal(encryptedSalary, inputProof);

        s.amount = salary;
        s.exists = true;
        _employees[period].push(employee);
        p.employeeCount += 1;

        // Salary ACL: contract (for later payout/proofs), the employee (own salary), the employer.
        FHE.allowThis(salary);
        FHE.allow(salary, employee);
        FHE.allow(salary, employer);

        // Use a fresh handle for the first salary too, so the period total never shares an
        // ACL-allowed handle with an employee's individual salary.
        p.totalSalary = FHE.isInitialized(p.totalSalary)
            ? FHE.add(p.totalSalary, salary)
            : FHE.add(salary, FHE.asEuint64(0));
        FHE.allowThis(p.totalSalary);
        FHE.allow(p.totalSalary, employer);

        emit SalarySet(period, employee, salary);
    }

    /// @notice Employer-triggered single salary payout. Transfers the employee's encrypted salary
    ///         from this contract's confidential balance straight to the employee wallet.
    /// @dev Transfers what the token reports as actually moved (`moved`), which is the encrypted
    ///      salary when the period is funded. Done one employee per transaction to keep FHE HCU
    ///      depth O(1); a "batch payroll" is the client sending one `paySalary` per employee.
    function paySalary(uint256 period, address employee) external onlyEmployer returns (euint64 moved) {
        return _pay(period, employee);
    }

    /// @notice Employee-triggered claim of their own encrypted salary for `period`.
    function claimSalary(uint256 period) external returns (euint64 moved) {
        return _pay(period, msg.sender);
    }

    function _pay(uint256 period, address employee) internal returns (euint64 moved) {
        EmployeeSalary storage s = _salaries[period][employee];
        if (!s.exists) revert NoSalary();
        if (s.paid) revert SalaryAlreadyPaid();

        // Mark paid before the external token call (checks-effects-interactions).
        s.paid = true;

        euint64 amount = s.amount;
        // ERC-7984 computes on the handle, so the token needs transient ACL access to it.
        FHE.allowTransient(amount, address(token));
        moved = token.confidentialTransfer(employee, amount);

        Period storage p = _periods[period];
        // Fresh handle on the first payout too: `moved` is ACL-visible to the employee, while the
        // period paid total must stay employer-only.
        p.paid = FHE.isInitialized(p.paid)
            ? FHE.add(p.paid, moved)
            : FHE.add(moved, FHE.asEuint64(0));
        FHE.allowThis(p.paid);
        FHE.allow(p.paid, employer);

        emit SalaryPaid(period, employee, moved);
    }

    // ---------------------------------------------------------------------
    // Selective disclosure: 1-bit income threshold proof
    // ---------------------------------------------------------------------

    /// @notice Prove that `msg.sender`'s salary in `period` is >= `threshold`, without revealing it.
    /// @dev Computes `FHE.ge(salary, threshold)` as an `ebool` and makes ONLY that 1-bit bool
    ///      publicly decryptable. The salary handle itself is never made public. Anyone can read the
    ///      result handle from {getProof} and ask the KMS relayer to publicly decrypt it; the result
    ///      can be written back on-chain with {finalizeProof}.
    ///      Privacy note: each proof leaks one comparison bit. Repeating proofs with many thresholds
    ///      narrows down the salary, so use coarse thresholds and a distinct proof per verifier.
    function proveIncomeAtLeast(uint256 period, uint64 threshold) external returns (uint256 proofId) {
        EmployeeSalary storage s = _salaries[period][msg.sender];
        if (!s.exists) revert NoSalary();

        ebool ok = FHE.ge(s.amount, threshold);
        FHE.allowThis(ok);
        FHE.makePubliclyDecryptable(ok);

        proofId = ++proofCount;
        _proofs[proofId] = IncomeProof({
            employee: msg.sender,
            period: period,
            threshold: threshold,
            result: ok,
            requestedAt: uint64(block.timestamp),
            finalized: false,
            verified: false
        });

        emit IncomeProofRequested(proofId, msg.sender, period, threshold, ok);
    }

    /// @notice Verify the KMS public-decryption proof for a threshold proof and record the result.
    /// @dev Can be called by anyone (typically the verifier). The clear `value` must match what
    ///      the KMS signed for the stored `result` handle, otherwise `FHE.checkSignatures` reverts.
    function finalizeProof(uint256 proofId, bool value, bytes calldata decryptionProof) external {
        IncomeProof storage pr = _proofs[proofId];
        if (pr.employee == address(0)) revert ProofNotFound();
        if (pr.finalized) revert ProofAlreadyFinalized();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(pr.result);
        FHE.checkSignatures(handles, abi.encode(value), decryptionProof);

        pr.finalized = true;
        pr.verified = value;

        emit IncomeProofFinalized(proofId, value);
    }

    // ---------------------------------------------------------------------
    // Auditor: period-total disclosure
    // ---------------------------------------------------------------------

    /// @notice Grant `auditor` read access to this period's encrypted payroll total.
    /// @dev ACL permissions are NOT revocable: once granted, the auditor can decrypt this period's
    ///      total forever (and only this total — not individual salaries). The period is locked for
    ///      salary changes when the first auditor is granted so the disclosed total is final.
    ///      To stop disclosure in a later period, simply do not grant an auditor there.
    function grantAuditorAccess(uint256 period, address auditor) external onlyEmployer {
        if (auditor == address(0)) revert ZeroAddress();

        Period storage p = _periods[period];
        if (!FHE.isInitialized(p.totalSalary)) revert NoSalary();

        if (!p.isAuditor[auditor]) {
            p.isAuditor[auditor] = true;
            p.auditors.push(auditor);
        }
        p.locked = true;

        FHE.allow(p.totalSalary, auditor);

        emit AuditorAccessGranted(period, auditor, p.totalSalary);
    }

    // ---------------------------------------------------------------------
    // Views (handles only; decryption is enforced by the ACL)
    // ---------------------------------------------------------------------

    function getSalary(uint256 period, address employee) external view returns (euint64) {
        return _salaries[period][employee].amount;
    }

    function isSalaried(uint256 period, address employee) external view returns (bool) {
        return _salaries[period][employee].exists;
    }

    function isPaid(uint256 period, address employee) external view returns (bool) {
        return _salaries[period][employee].paid;
    }

    function getPeriodFunded(uint256 period) external view returns (euint64) {
        return _periods[period].funded;
    }

    function getPeriodPaid(uint256 period) external view returns (euint64) {
        return _periods[period].paid;
    }

    function getPeriodTotal(uint256 period) external view returns (euint64) {
        return _periods[period].totalSalary;
    }

    function getPeriodInfo(uint256 period)
        external
        view
        returns (uint32 employeeCount, bool locked, address[] memory auditors)
    {
        Period storage p = _periods[period];
        return (p.employeeCount, p.locked, p.auditors);
    }

    function getEmployees(uint256 period) external view returns (address[] memory) {
        return _employees[period];
    }

    function hasAuditorAccess(uint256 period, address auditor) external view returns (bool) {
        return _periods[period].isAuditor[auditor];
    }

    function getProof(uint256 proofId)
        external
        view
        returns (
            address employee,
            uint256 period,
            uint64 threshold,
            ebool result,
            uint64 requestedAt,
            bool finalized,
            bool verified
        )
    {
        IncomeProof storage pr = _proofs[proofId];
        return (
            pr.employee,
            pr.period,
            pr.threshold,
            pr.result,
            pr.requestedAt,
            pr.finalized,
            pr.verified
        );
    }
}
