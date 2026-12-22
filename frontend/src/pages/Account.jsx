import { useEffect, useState } from "react";
import { Navigate } from "react-router";

import {
  AccountStatus,
  useAccount,
} from "../components/AgoraAccount";

import { LogoutButton } from "../components/AgoraAuth";
import "./Account.css";

const chains = {
  new_world: "New World Clubcard",
  woolworths: "Woolworths Everyday Rewards",
  paknsave: "PAK’nSAVE",
};


function ProfileForm({ account, children }) {
  const {
    saveAccount,
    saving,
    saveError,
  } = useAccount();


  const [setup] = useState(
    !account.display_name?.trim()
  );

  const [name, setName] = useState(
    account.display_name ?? ""
  );

  const [choices, setChoices] = useState({});

  const [saved, setSaved] = useState(false);


  if (setup && account.display_name?.trim()) {
    return <Navigate to="/list" replace />;
  }


  const displayName = name.trim();

  const validName =
    displayName.length > 0 &&
    !/\p{Cc}/u.test(displayName);


  const memberships = Object.fromEntries(
    Object.entries(choices).filter(
      ([chain, enabled]) =>
        account.memberships[chain] !== enabled
    )
  );


  const changes = {};

  if (displayName !== account.display_name) {
    changes.display_name = displayName;
  }

  if (Object.keys(memberships).length) {
    changes.memberships = memberships;
  }


  const canSave =
    validName &&
    Object.keys(changes).length > 0 &&
    !saving;


  async function submit(event) {
    event.preventDefault();

    if (!canSave) return;

    if (await saveAccount(changes)) {
      setName(displayName);
      setChoices({});
      setSaved(true);
    }
  }


  return (
    <main
      className={
        setup
          ? "account-page profile-setup"
          : "page profile-settings"
      }
    >
      <div
        className={
          setup ? "account-content" : "profile-content"
        }
      >

        <header
          className={
            setup ? "profile-welcome" : "page-heading"
          }
        >
          <h1>
            {setup ? "Welcome to Agora" : "My account"}
          </h1>

          {setup && (
            <p className="account-description">
              Let’s personalise your shopping experience.
            </p>
          )}
        </header>


        <form
          className="account-form profile-form"
          onSubmit={submit}
          onChange={() => setSaved(false)}
        >

          <section className="account-field">

            {!setup && (
              <h2>Personal information</h2>
            )}

            <label htmlFor="display-name">
              {setup
                ? "What should we call you?"
                : "Display name"}
            </label>

            <input
              id="display-name"
              placeholder="Enter your display name"
              autoComplete="nickname"
              required
              maxLength={80}
              disabled={saving}
              value={name}
              onChange={(event) =>
                setName(event.target.value)
              }
            />

            {name && !validName && (
              <p className="account-error" role="alert">
                Enter a valid display name.
              </p>
            )}

          </section>


          <fieldset
            className="profile-memberships"
            disabled={saving}
          >

            <legend>
              {setup
                ? "Which memberships do you have?"
                : "Supermarket memberships"}
            </legend>

            <p>
              {setup
                ? "Select any that apply to include member prices. You can change these later."
                : "Include member prices from these supermarkets in your comparisons."}
            </p>


            {Object.entries(chains).map(
              ([chain, label]) => (

                <label key={chain}>

                  <input
                    type="checkbox"
                    role={setup ? undefined : "switch"}

                    checked={
                      choices[chain] ??
                      account.memberships[chain]
                    }

                    onChange={(event) =>
                      setChoices({
                        ...choices,
                        [chain]: event.target.checked,
                      })
                    }
                  />

                  {label}

                </label>

              )
            )}

          </fieldset>


          <div className="profile-actions">

            <button
              type="submit"
              className="account-submit"
              disabled={!canSave}
            >
              {saving
                ? "Saving…"
                : setup
                  ? "Continue"
                  : "Save changes"}
            </button>


            {saveError && (
              <p className="account-error" role="alert">
                {saveError}
              </p>
            )}


            {saved && (
              <p className="account-feedback" role="status">
                Changes saved.
              </p>
            )}

          </div>

        </form>

        {children}

      </div>
    </main>
  );
}

export default function Account() {
  const {
    account,
    checking,
    signedIn,
  } = useAccount();

  const [isLoggingOut, setIsLoggingOut] = useState(false);


  useEffect(() => {
    const previous = document.title;

    document.title = "Account | Agora";

    return () => {
      document.title = previous;
    };
  }, []);


  if (!checking && !signedIn) {
    return (
      <Navigate
        to={isLoggingOut ? "/" : "/login"}
        replace
      />
    );
  }


  const logout = (
    <LogoutButton
      isLoggingOut={isLoggingOut}
      setIsLoggingOut={setIsLoggingOut}
    />
  );


  if (!account) {
    return (
      <AccountStatus>
        {signedIn && logout}
      </AccountStatus>
    );
  }


  return (
    <ProfileForm
      key={account.id}
      account={account}
    >
      {logout}
    </ProfileForm>
  );
}