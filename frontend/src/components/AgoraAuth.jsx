import { useState } from "react";
import { AuthProvider, useDescope } from "@descope/react-sdk";
import { NavLink, useNavigate } from "react-router";

import {
  AccountProvider,
  useAccount,
} from "./AgoraAccount";


export const descopeProjectId =
  "Paps23MXQCEoZeh2uIa57PaaBenZ61qa";


export function AgoraAuthProvider({ children }) {
  if (!descopeProjectId) return children;

  return (
    <AuthProvider projectId={descopeProjectId}>
      <AccountProvider>
        {children}
      </AccountProvider>
    </AuthProvider>
  );
}


function LoginLink() {
  return (
    <NavLink
      to="/login"
      className="agora-account-nav-link"
    >
      Log in
    </NavLink>
  );
}


export function LogoutButton({
  isLoggingOut,
  setIsLoggingOut,
}) {
  const { saving } = useAccount();
  const { logout } = useDescope();

  const navigate = useNavigate();

  const [logoutError, setLogoutError] = useState(false);


  async function handleLogout() {
    setLogoutError(false);
    setIsLoggingOut(true);

    try {
      const result = await logout();

      if (result.ok) {
        navigate("/", { replace: true });
        return;
      }

    } catch {
      // Allow retry if Descope could not end the session.
    }

    setLogoutError(true);
    setIsLoggingOut(false);
  }


  return (
    <div className="agora-account-nav">

      <button
        type="button"
        className="profile-logout"
        onClick={handleLogout}
        disabled={isLoggingOut || saving}
        aria-busy={isLoggingOut}
      >
        Log out
      </button>

      {logoutError && (
        <p className="account-error" role="alert">
          Couldn’t log out. Try again.
        </p>
      )}

    </div>
  );
}


export function AccountNav() {
  const { account, signedIn } = useAccount();

  if (!signedIn) return <LoginLink />;

  const name =
    account?.display_name?.trim() || "Account";

  return (
    <NavLink
      to="/account"
      className="agora-account-nav-link profile-link"
      title={name}
    >
      {name}
    </NavLink>
  );
}