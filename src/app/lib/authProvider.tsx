import { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { registerAuthHandler } from './apiAuth';
import { fetchCustomerSession, logoutCustomer } from './customerApi';
import { clearIntent, rememberIntent, takeReturnPath } from './signInGate';
import { markSignedIn, markSignedOut, tabSessionReady } from './tabSession';

export interface CustomerSession {
  id: number;
  fullName: string;
  phone: string;
  email?: string;
  region: string;
  district?: string;
  county?: string;
  subCounty?: string;
  parish?: string;
  village?: string;
  placeId?: string;
  address: string;
}

export interface CustomerInfo {
  fullName: string;
  phone: string;
  region: string;
  district: string;
  county: string;
  subCounty: string;
  parish: string;
  village: string;
  placeId: string;
  address: string;
  /** Optional pin from "use my current location". Routed on region/district, not this. */
  lat?: number;
  lng?: number;
  accuracyM?: number;
  locationSource?: 'gps' | 'manual';
}

const EMPTY_INFO: CustomerInfo = {
  fullName: '',
  phone: '',
  region: '',
  district: '',
  county: '',
  subCounty: '',
  parish: '',
  village: '',
  placeId: '',
  address: '',
};

interface AuthContextType {
  customerSession: CustomerSession | null;
  customerInfo: CustomerInfo;
  setCustomerInfo: (info: CustomerInfo) => void;
  purchaseError: string | null;
  setPurchaseError: (message: string | null) => void;
  orderReference: string | null;
  setOrderReference: (reference: string | null) => void;
  /** Signs in and returns to where the shopper was asked to sign in, else `fallback`. */
  login: (customer: CustomerSession, fallback?: string) => void;
  logout: () => void;
  /** False until the server has said whether this browser is signed in. */
  sessionChecked: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

function infoFromSession(customer: CustomerSession): CustomerInfo {
  return {
    fullName: customer.fullName,
    phone: customer.phone,
    region: customer.region,
    district: customer.district || '',
    county: customer.county || '',
    subCounty: customer.subCounty || '',
    parish: customer.parish || '',
    village: customer.village || '',
    placeId: customer.placeId || '',
    address: customer.address,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [customerSession, setCustomerSession] = useState<CustomerSession | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [customerInfo, setCustomerInfoState] = useState<CustomerInfo>(EMPTY_INFO);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [orderReference, setOrderReference] = useState<string | null>(null);
  const navigate = useNavigate();

  // Restore the session on load. The cookie is HttpOnly, so the browser cannot
  // read it; only the server can say whether it is still valid.
  useEffect(() => {
    let cancelled = false;

    // Wait until a session left by closed tabs has been ended (lib/tabSession),
    // so a fresh visit never shows the previous person's account.
    tabSessionReady()
      .then(() => fetchCustomerSession())
      .then((profile) => {
        if (cancelled || !profile) return;
        setCustomerSession(profile);
        setCustomerInfoState(infoFromSession(profile));
      })
      .catch(() => {
        // Offline or API not running: stay signed out, the shop still works.
      })
      .finally(() => {
        if (!cancelled) setSessionChecked(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // A 401 means a signed-in customer's session has ended: clear it and ask
  // them to sign in again. A guest who was never signed in is left where they
  // are — sending them to the home page mid-checkout helped nobody.
  const sessionRef = useRef<CustomerSession | null>(null);
  sessionRef.current = customerSession;
  useEffect(() => {
    registerAuthHandler(() => {
      if (!sessionRef.current) return;
      markSignedOut('customer');
      // Back to the same page after signing in again, with the reason shown.
      rememberIntent({
        returnTo: `${window.location.pathname.replace(import.meta.env.BASE_URL.replace(/\/$/, ''), '') || '/'}`,
        note: 'You were signed out because the session ended: 30 minutes without activity, or it was closed elsewhere. Sign in to carry on where you were.',
      });
      setCustomerSession(null);
      setCustomerInfoState(EMPTY_INFO);
      setPurchaseError(null);
      setOrderReference(null);
      navigate('/login');
    });
  }, []);

  const login = useCallback((customer: CustomerSession, fallback = '/profile') => {
    markSignedIn('customer');
    setCustomerSession(customer);
    setCustomerInfoState(infoFromSession(customer));
    navigate(takeReturnPath() ?? fallback);
  }, []);

  const logout = useCallback(() => {
    // End the session on the server too. This used to clear only the screen,
    // so the HttpOnly cookie stayed valid and a reload signed the customer
    // straight back in — on a shared phone, the next person was them.
    void logoutCustomer().catch(() => undefined);
    markSignedOut('customer');
    clearIntent();
    setCustomerSession(null);
    setCustomerInfoState(EMPTY_INFO);
    setPurchaseError(null);
    setOrderReference(null);
    navigate('/');
  }, []);

  const value: AuthContextType = {
    sessionChecked,
    customerSession,
    customerInfo,
    setCustomerInfo: setCustomerInfoState,
    purchaseError,
    setPurchaseError,
    orderReference,
    setOrderReference,
    login,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
