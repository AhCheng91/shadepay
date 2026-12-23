import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Address } from 'viem';
import { CHAIN_ID } from './config';
import { useChainState } from './hooks/useChainState';
import { resetWalletSdk } from './lib/fhe';
import { describeError } from './lib/tx';
import type { WalletSession } from './lib/session';
import { detectWallet, getChainId, requestAccounts, switchToBscTestnet } from './lib/wallet';
import { Footer, TopBar } from './components/TopBar';
import { Hero } from './components/Hero';
import { Tabs, type TabKey } from './components/Tabs';
import { OverviewView } from './components/OverviewView';
import { EmployerView } from './components/EmployerView';
import { EmployeeView } from './components/EmployeeView';
import { VerifierView } from './components/VerifierView';
import { AuditorView } from './components/AuditorView';

const TAB_KEYS: TabKey[] = ['overview', 'employer', 'employee', 'verifier', 'auditor'];

function tabFromHash(hash: string): TabKey {
  const k = hash.replace('#', '').toLowerCase() as TabKey;
  return TAB_KEYS.includes(k) ? k : 'overview';
}

export default function App() {
  const chain = useChainState();
  const refresh = useCallback(() => chain.refresh(), [chain.refresh]);

  const [tab, setTab] = useState<TabKey>(() => tabFromHash(window.location.hash));
  const tabsRef = useRef<HTMLDivElement | null>(null);

  const info = useMemo(() => detectWallet(), []);
  const [account, setAccount] = useState<Address | undefined>();
  const [chainId, setChainId] = useState<number | undefined>();
  const [connecting, setConnecting] = useState(false);
  const [walletError, setWalletError] = useState<string | undefined>();

  /* Restore an already-authorised wallet silently + follow wallet events. */
  useEffect(() => {
    const eth = window.ethereum;
    if (!eth) return;
    let cancelled = false;

    (async () => {
      try {
        const accs = (await eth.request({ method: 'eth_accounts' })) as Address[];
        if (!cancelled && Array.isArray(accs) && accs.length > 0) {
          setAccount(accs[0]);
          const hex = (await eth.request({ method: 'eth_chainId' })) as string;
          setChainId(Number.parseInt(hex, 16));
        }
      } catch {
        /* wallet may reject silent eth_accounts — ignore */
      }
    })();

    const onAccounts = (...args: unknown[]) => {
      const accs = args[0] as Address[] | undefined;
      setAccount(accs && accs.length > 0 ? accs[0] : undefined);
      resetWalletSdk();
    };
    const onChain = (...args: unknown[]) => {
      const hex = args[0] as string | undefined;
      if (hex) setChainId(Number.parseInt(hex, 16));
      resetWalletSdk();
    };

    eth.on?.('accountsChanged', onAccounts);
    eth.on?.('chainChanged', onChain);
    return () => {
      cancelled = true;
      eth.removeListener?.('accountsChanged', onAccounts);
      eth.removeListener?.('chainChanged', onChain);
    };
  }, []);

  /* Follow hash links (#employer etc.). */
  useEffect(() => {
    const onHash = () => setTab(tabFromHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = useCallback((next: TabKey) => {
    setTab(next);
    try {
      window.history.replaceState(null, '', next === 'overview' ? window.location.pathname + window.location.search : `#${next}`);
    } catch {
      /* ignore */
    }
    requestAnimationFrame(() => {
      tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  const connect = useCallback(async () => {
    setWalletError(undefined);
    if (!window.ethereum) {
      setWalletError('No EVM wallet detected in this browser. Install MetaMask, Binance Wallet or OKX Wallet — or keep exploring in read-only mode.');
      return;
    }
    setConnecting(true);
    try {
      const accs = await requestAccounts();
      if (!accs.length) throw new Error('No account was authorised.');
      let cid = await getChainId();
      if (cid !== CHAIN_ID) {
        try {
          await switchToBscTestnet();
          cid = await getChainId();
        } catch {
          /* user declined the network switch — keep the wallet connected, banner will prompt */
        }
      }
      setAccount(accs[0]);
      setChainId(cid);
      resetWalletSdk();
    } catch (err) {
      setWalletError(describeError(err));
    } finally {
      setConnecting(false);
    }
  }, []);

  const switchChain = useCallback(async () => {
    setWalletError(undefined);
    try {
      await switchToBscTestnet();
      setChainId(await getChainId());
      resetWalletSdk();
    } catch (err) {
      setWalletError(describeError(err));
    }
  }, []);

  const disconnect = useCallback(() => {
    setAccount(undefined);
    resetWalletSdk();
  }, []);

  const wallet: WalletSession = useMemo(
    () => ({
      available: info.available,
      walletName: info.name,
      account,
      chainId,
      wrongChain: !!account && chainId !== undefined && chainId !== CHAIN_ID,
      connecting,
      error: walletError,
      connect,
      switchChain,
      disconnect,
    }),
    [info, account, chainId, connecting, walletError, connect, switchChain, disconnect],
  );

  return (
    <div className="app">
      <div className="bg-decor" aria-hidden="true" />
      <TopBar wallet={wallet} chain={chain} />
      <main className="main">
        <Hero chain={chain} refresh={refresh} onNavigate={navigate} />
        <div ref={tabsRef} className="tabs-wrap">
          <Tabs active={tab} onChange={navigate} />
        </div>

        {tab === 'overview' && <OverviewView state={chain} refresh={refresh} />}
        {tab === 'employer' && <EmployerView wallet={wallet} chain={chain} refresh={refresh} />}
        {tab === 'employee' && <EmployeeView wallet={wallet} chain={chain} refresh={refresh} onNavigate={navigate} />}
        {tab === 'verifier' && <VerifierView wallet={wallet} chain={chain} refresh={refresh} />}
        {tab === 'auditor' && <AuditorView wallet={wallet} chain={chain} refresh={refresh} />}
      </main>
      <Footer />
    </div>
  );
}
