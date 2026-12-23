// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title MockConfidentialUSD — LOCAL-TEST-ONLY ERC-7984-like confidential token
/// @notice Mirrors the behavior of Zama's cUSDCMock that ShadePay integrates with on BSC Testnet:
///         - encrypted balances (`euint64`)
///         - `confidentialTransfer(to, amount)` / `confidentialTransferFrom(from, to, amount)`
///         - `setOperator(operator, until)` / `isOperator(holder, spender)`
///         - an insufficient balance moves an encrypted zero instead of reverting (ERC-7984)
///         It is NEVER deployed to a live network: BSC Testnet uses the real cUSDCMock at
///         0xbD875FBC6048461f703691793049Da082CeF9e78. `mint` is a plaintext test faucet.
contract MockConfidentialUSD is ZamaMultiChainConfig {
    string public constant name = "Confidential USDC (Mock)";
    string public constant symbol = "cUSDCMock";
    uint8 public constant decimals = 6;

    mapping(address => euint64) private _balances;
    mapping(address => mapping(address => uint48)) private _operatorUntil;
    euint64 private _totalSupply;

    event ConfidentialTransfer(address indexed from, address indexed to, euint64 amount);

    function confidentialBalanceOf(address account) external view returns (euint64) {
        return _balances[account];
    }

    function confidentialTotalSupply() external view returns (euint64) {
        return _totalSupply;
    }

    function isOperator(address holder, address spender) public view returns (bool) {
        return holder == spender || block.timestamp <= _operatorUntil[holder][spender];
    }

    function setOperator(address operator, uint48 until) external {
        _operatorUntil[msg.sender][operator] = until;
    }

    /// @dev Test-only plaintext faucet (the real cUSDCMock is funded via USDCMock.wrap).
    function mint(address to, uint64 amount) external {
        euint64 minted = FHE.asEuint64(amount);
        FHE.allowThis(minted);
        FHE.allow(minted, to);

        euint64 newSupply = FHE.isInitialized(_totalSupply) ? FHE.add(_totalSupply, minted) : minted;
        FHE.allowThis(newSupply);
        _totalSupply = newSupply;

        euint64 newBalance = FHE.isInitialized(_balances[to]) ? FHE.add(_balances[to], minted) : minted;
        FHE.allowThis(newBalance);
        FHE.allow(newBalance, to);
        _balances[to] = newBalance;

        emit ConfidentialTransfer(address(0), to, minted);
    }

    function confidentialTransfer(
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external returns (euint64) {
        return _transfer(msg.sender, to, FHE.fromExternal(encryptedAmount, inputProof));
    }

    function confidentialTransfer(address to, euint64 amount) external returns (euint64) {
        require(FHE.isAllowed(amount, msg.sender), "Unauthorized use of encrypted amount");
        return _transfer(msg.sender, to, amount);
    }

    function confidentialTransferFrom(
        address from,
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external returns (euint64) {
        require(isOperator(from, msg.sender), "Unauthorized spender");
        return _transfer(from, to, FHE.fromExternal(encryptedAmount, inputProof));
    }

    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64) {
        require(FHE.isAllowed(amount, msg.sender), "Unauthorized use of encrypted amount");
        require(isOperator(from, msg.sender), "Unauthorized spender");
        euint64 moved = _transfer(from, to, amount);
        FHE.allowTransient(moved, msg.sender);
        return moved;
    }

    /// @dev Mirrors ERC-7984 `_update`: moves `min(amount, balance)` (encrypted 0 on shortfall).
    function _transfer(address from, address to, euint64 amount) internal returns (euint64 moved) {
        require(from != address(0), "Invalid sender");
        require(to != address(0), "Invalid receiver");

        euint64 fromBalance = _balanceOrZero(from);
        euint64 toBalance = _balanceOrZero(to);

        ebool success = FHE.le(amount, fromBalance);
        moved = FHE.select(success, amount, FHE.asEuint64(0));

        euint64 newFrom = FHE.sub(fromBalance, moved);
        FHE.allowThis(newFrom);
        FHE.allow(newFrom, from);
        _balances[from] = newFrom;

        euint64 newTo = FHE.add(toBalance, moved);
        FHE.allowThis(newTo);
        FHE.allow(newTo, to);
        _balances[to] = newTo;

        FHE.allow(moved, from);
        FHE.allow(moved, to);
        FHE.allowThis(moved);

        emit ConfidentialTransfer(from, to, moved);
    }

    /// @dev Treats a never-funded balance as an encrypted zero handle.
    function _balanceOrZero(address account) internal returns (euint64 balance) {
        balance = _balances[account];
        if (!FHE.isInitialized(balance)) {
            balance = FHE.asEuint64(0);
            FHE.allowThis(balance);
            FHE.allow(balance, account);
        }
    }
}
