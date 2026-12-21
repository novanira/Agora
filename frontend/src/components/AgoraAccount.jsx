import {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

import { useSession, useUser } from "@descope/react-sdk";

const ACCOUNT_URL =
  "https://agora-72bb.onrender.com/me/bootstrap";


const AccountContext = createContext({
  account: null,
  signedIn: false,
  checking: false,
  error: null,
});


export function useAccount() {
  return useContext(AccountContext);
}


export function AccountProvider({ children }) {
  const {
    isAuthenticated,
    isSessionLoading,
    sessionToken,
    claims,
  } = useSession();

  const { user } = useUser();

  const userId = claims?.sub ?? user?.userId;

  console.log("Agora session check:", {
    isAuthenticated,
    isSessionLoading,
    hasToken: Boolean(sessionToken),
    hasUserId: Boolean(claims?.sub),
  });

  if (!isAuthenticated) {
    return (
      <AccountContext.Provider
        value={{
          account: null,
          signedIn: false,
          checking: isSessionLoading,
          error: null,
        }}
      >
        {children}
      </AccountContext.Provider>
    );
  }

  return (
    <SignedInAccount
      key={userId}
      userId={userId}
      token={sessionToken}
    >
      {children}
    </SignedInAccount>
  );
}


function SignedInAccount({ children, userId, token }) {
  const [account, setAccount] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (account) return;

    if (!token) {
      setError("Missing Descope session token.");
      return;
    }

    const controller = new AbortController();

    async function loadAccount() {
      if (controller.signal.aborted) return;

      try {
        const response = await fetch(ACCOUNT_URL, {
          method: "POST",

          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },

          body: JSON.stringify({}),

          signal: controller.signal,
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
        });

        if (!response.ok) {
          throw new Error(
            `Account request failed: ${response.status}`
          );
        }

        const data = await response.json();

        if (!data.id || (userId && data.id !== userId)) {
          throw new Error("Account identity mismatch.");
        }

        if (!controller.signal.aborted) {
          setAccount(data);
          setError(null);
        }

      } catch (error) {
        if (controller.signal.aborted) return;

        console.error("Account loading failed:", error);
        setError(error.message);
      }
    }

    queueMicrotask(loadAccount);

    return () => controller.abort();

  }, [account, userId, token]);

  return (
    <AccountContext.Provider
      value={{
        account,
        signedIn: true,
        checking: !account && !error,
        error,
      }}
    >
      {children}
    </AccountContext.Provider>
  );
}