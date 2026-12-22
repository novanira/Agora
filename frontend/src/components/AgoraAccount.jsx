import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { useSession } from "@descope/react-sdk";


const ACCOUNT_URL = "https://agora-72bb.onrender.com/me";


const AccountContext = createContext({
  account: null,
  signedIn: false,
  checking: false,
  error: null,
});


export function useAccount() {
  return useContext(AccountContext);
}


// Retrieve the user ID from the existing session token.
// The backend independently verifies authentication.
function tokenSubject(token) {
  try {
    const payload = token
      .split(".")[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    return JSON.parse(atob(payload)).sub;
  } catch {
    return null;
  }
}


async function requestAccount(token, userId, changes, signal) {
  const response = await fetch(
    changes ? ACCOUNT_URL : ACCOUNT_URL + "/bootstrap",
    {
      method: changes ? "PATCH" : "POST",

      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },

      body: JSON.stringify(changes ?? {}),

      signal,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    }
  );

  if (!response.ok) {
    throw new Error("Account request failed.");
  }

  const data = await response.json();

  if (!data.id || (userId && data.id !== userId)) {
    throw new Error("Account identity mismatch.");
  }

  return data;
}


export function AccountProvider({ children }) {
  const {
    isAuthenticated,
    isSessionLoading,
    sessionToken,
    claims,
  } = useSession();

  const token = isAuthenticated && sessionToken;

  const subject = useMemo(
    () => token && tokenSubject(token),
    [token]
  );

  const userId = subject || claims?.sub;
  const session = token && (userId || token);

  const [state, setState] = useState(null);


  // Keep the application mounted and isolate each user's data.
  const current =
    session && state?.session === session ? state : null;

  const account = current?.account ?? null;
  const needsAccount = !current;

  const error =
    isAuthenticated && !token && !isSessionLoading
      ? "Your session is unavailable. Please log in again."
      : current?.error;


  useEffect(() => {
    if (!token) {
      setState(null);
      return;
    }

    if (!needsAccount) return;

    const controller = new AbortController();
    const { signal } = controller;

    queueMicrotask(async () => {
      if (signal.aborted) return;

      try {
        const data = await requestAccount(
          token,
          userId,
          null,
          signal
        );

        if (!signal.aborted) {
          setState({
            session,
            account: data,
          });
        }
      } catch {
        if (!signal.aborted) {
          setState({
            session,
            error: "Couldn’t load your account.",
          });
        }
      }
    });

    return () => controller.abort();

  }, [token, userId, session, needsAccount]);


  function retry() {
    if (!token) return window.location.reload();

    setState(null);
  }


  async function saveAccount(changes) {
    if (!account || current.saving) return false;

    // Apply membership changes immediately.
    const pending = {
      session,
      saving: true,

      account: changes.memberships
        ? {
            ...account,
            memberships: {
              ...account.memberships,
              ...changes.memberships,
            },
          }
        : account,
    };

    setState(pending);

    try {
      const data = await requestAccount(
        token,
        account.id,
        changes
      );

      // Avoid recalculating the basket when the saved
      // memberships match the changes already displayed.
      const { memberships } = pending.account;

      if (
        Object.keys(memberships).every(
          (chain) => memberships[chain] === data.memberships[chain]
        )
      ) {
        data.memberships = memberships;
      }

      setState((previous) =>
        previous === pending
          ? { session, account: data }
          : previous
      );

      return true;

    } catch {
      // Restore the previous account if saving fails.
      setState((previous) =>
        previous === pending
          ? {
              session,
              account,
              saveError: "Couldn’t save your changes. Please try again.",
            }
          : previous
      );

      return false;
    }
  }


  return (
    <AccountContext.Provider
      value={{
        account,
        signedIn: isAuthenticated,

        checking: isAuthenticated
          ? !account && !error
          : isSessionLoading,

        error,
        retry,
        saveAccount,
        saving: !!current?.saving,
        saveError: current?.saveError,
      }}
    >
      {children}
    </AccountContext.Provider>
  );
}


export function AccountStatus({ children }) {
  const { error, retry } = useAccount();

  return (
    <main className="account-page">
      <div className="account-content">
        {error ? (
          <>
            <p className="account-error" role="alert">
              {error}
            </p>

            <button type="button" onClick={retry}>
              Try again
            </button>
          </>
        ) : (
          <p role="status">Loading your account…</p>
        )}

        {children}
      </div>
    </main>
  );
}