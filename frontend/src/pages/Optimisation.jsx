import { useEffect, useMemo, useState } from "react";
import { Link, useNavigationType } from "react-router";
import { buildBasket, formatPrice, productSize, SHORTLIST_SIZE } from "../services/optimisation.js";
import { useBasketCatalog, useProductSelections } from "../services/useBasketCatalog.js";
import "./Optimisation.css";
import { useAccount } from "../components/AgoraAccount";

const MEMBERSHIP_KEY = "agora-member-prices";
const MEMBER_PRICE_LABELS = {
  new_world: "Use New World member prices",
  woolworths: "Use Woolworths member prices",
  paknsave: "Use PAK’nSAVE member prices",
};
const NO_MEMBERSHIPS = {};

let savedMemberships = {};


function useMembershipPrices() {
  const {
    signedIn,
    checking,
    account,
    saveAccount,
  } = useAccount();


  const [memberships, setMemberships] = useState(() => {
    try {
      return (
        JSON.parse(localStorage.getItem(MEMBERSHIP_KEY))
        ?? savedMemberships
      );
    } catch {
      return savedMemberships;
    }
  });


  // Authenticated users
  if (checking || signedIn) {
    return [
      account?.memberships ?? NO_MEMBERSHIPS,

      (chain, enabled) =>
        saveAccount({
          memberships: {
            [chain]: enabled,
          },
        }),
    ];
  }


  // Guest users
  function setMembership(chain, enabled) {
    const next = {
      ...memberships,
      [chain]: enabled,
    };

    savedMemberships = next;
    setMemberships(next);

    try {
      localStorage.setItem(
        MEMBERSHIP_KEY,
        JSON.stringify(next)
      );
    } catch {
      // Keep the choice in memory if storage is unavailable.
    }
  }


  return [memberships, setMembership];
}


export function MemberPriceControls({
  className,
  chains,
  memberships,
  setMembership,
}) {
  const {
    checking,
    error,
    retry,
    saving,
    saveError,
  } = useAccount();


  return (
    <div
      className={className}
      role="group"
      aria-label="Member prices"
    >

      {chains.map((chain) => (
        <label key={chain}>

          <input
            type="checkbox"
            checked={memberships[chain] === true}
            disabled={checking || saving || !!error}
            onChange={(event) =>
              setMembership(chain, event.target.checked)
            }
          />

          {MEMBER_PRICE_LABELS[chain]}

        </label>
      ))}


      {checking && (
        <span role="status">
          Loading member prices…
        </span>
      )}


      {error && (
        <span className="account-error" role="alert">

          Member prices are unavailable.{" "}

          <button type="button" onClick={retry}>
            Try again
          </button>

        </span>
      )}


      {saveError && (
        <span className="account-error" role="alert">
          {saveError}
        </span>
      )}

    </div>
  );
}

function toCents(value) {
  if (!Number.isFinite(value) || value < 0) return null;
  const cents = Math.round(value * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function getOfferPrice(offer, memberships) {
  if (!offer?.available) return null;

  const { unitCents, product, storeKey } = offer;
  const listed = { unitCents, originalUnitCents: null, label: "" };
  const promotion = product.promotion;
  const memberOnly = promotion?.type === "MEMBERSHIP_DISCOUNT" || promotion?.requires_membership === true;
  if (promotion?.type !== "DISCOUNT" && promotion?.type !== "MEMBERSHIP_DISCOUNT") return listed;
  if (promotion.quantity != null && promotion.quantity !== 1) return listed;
  if (!memberOnly && promotion.requires_membership != null && promotion.requires_membership !== false) return listed;

  const discount = toCents(promotion.price) ?? toCents(promotion.total_price);
  if (discount === null || discount > unitCents) return listed;

  // If the listing price is already discounted, the supplied original price is the comparison price.
  const original = [promotion.original_price, product.original_price]
    .map(toCents)
    .find((cents) => cents !== null && cents > unitCents) ?? null;
  const regular = discount < unitCents ? unitCents : original;
  const chain = storeKey.split(":", 1)[0];
  if (memberOnly && memberships[chain] !== true) {
    return { unitCents: regular, originalUnitCents: null, label: `Member price ${formatPrice(discount)} each` };
  }

  return { unitCents: discount, originalUnitCents: regular, label: memberOnly ? "Member price" : "Special price" };
}

// eslint-disable-next-line react-refresh/only-export-components -- Both pages share the same pricing rules.
export { MEMBER_PRICE_LABELS, getOfferPrice, useMembershipPrices };

function discountedCatalog(catalog, memberships) {
  const productsByQuery = new Map();
  const automaticByQuery = new Map();

  for (const [query, choices] of catalog.productsByQuery) {
    const byStore = new Map();
    function priceListing(offer) {
      if (!byStore.has(offer.storeKey)) byStore.set(offer.storeKey, new Map());
      const listings = byStore.get(offer.storeKey);
      if (!listings.has(offer.rank)) {
        const discount = getOfferPrice(offer, memberships);
        const priced = discount?.label ? {
          ...offer,
          available: discount.unitCents !== null,
          unitCents: discount.unitCents,
          product: { ...offer.product, discount },
        } : offer;
        listings.set(offer.rank, { offer, priced });
      }
      return listings.get(offer.rank).priced;
    }

    productsByQuery.set(query, choices.map((choice) => ({
      ...choice,
      offers: new Map([...choice.offers].map(([store, offer]) => [store, priceListing(offer)])),
    })));

    const original = catalog.automaticByQuery.get(query);
    for (const offer of original?.values() ?? []) priceListing(offer);
    const automatic = new Map();
    for (const [store, listings] of byStore) {
      let unavailable = 0;
      for (const [rank, { offer, priced }] of [...listings].sort(([a], [b]) => a - b)) {
        if (!offer.available) {
          unavailable += 1;
          continue;
        }
        // Product grouping can hide a listing. Keep the original winner and avoid admitting later results.
        if (rank - unavailable >= SHORTLIST_SIZE && offer !== original?.get(store)) continue;
        const current = automatic.get(store);
        if (priced.available && (!current || priced.unitCents < current.unitCents)) automatic.set(store, priced);
      }
    }
    automaticByQuery.set(query, automatic);
  }

  return { ...catalog, productsByQuery, automaticByQuery };
}

function productLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch {
    // Products can be displayed without a link.
  }
  return null;
}

function ProductList({ items }) {
  return (
    <ul className="optimisation-products">
      {items.map(({ key, query, count, product, unitCents, totalCents }) => {
        const link = productLink(product.product_url);
        const size = productSize(product);
        const discount = product.discount;

        return (
          <li className="optimisation-product" key={key}>
            <div>
              <span className="optimisation-query">{query}{count > 1 && ` × ${count}`}</span>
              {link ? (
                <a href={link} target="_blank" rel="noreferrer">{product.name}</a>
              ) : (
                <strong>{product.name}</strong>
              )}
              {size && <span className="optimisation-note">{size}</span>}
              {discount?.label && <span className="optimisation-note">{discount.label}</span>}
            </div>
            <div>
              {discount?.originalUnitCents != null && discount.originalUnitCents > unitCents && (
                <span className="optimisation-note">
                  {count > 1 ? "Original total" : "Original price"}{" "}
                  <del>{formatPrice(discount.originalUnitCents * count)}</del>
                </span>
              )}
              <strong>{formatPrice(totalCents)}</strong>
              {count > 1 && (
                <span className="optimisation-note">{formatPrice(unitCents)} each</span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function BasketResults({ basket, requestedCount, chains, memberships, setMembership }) {
  const { groups, branches, missing, itemCount, totalCents } = basket;

  return (
    <>
      <section className="optimisation-overview" aria-labelledby="optimisation-total">
        <div className="optimisation-total">
          <h2 id="optimisation-total">{itemCount === requestedCount ? "Estimated basket total" : "Estimated subtotal"}</h2>
          {itemCount > 0 && <strong className="optimisation-price">{formatPrice(totalCents)}</strong>}
          <p role="status">
            {itemCount} of {requestedCount} items found
            {groups.length > 0 && ` across ${groups.length} ${groups.length === 1 ? "store" : "stores"}`}
          </p>
        </div>
        <MemberPriceControls
          className="optimisation-memberships"
          chains={chains}
          memberships={memberships}
          setMembership={setMembership}
        />
        <p className="optimisation-note">
          Agora compares branch prices for your chosen products. For items set to “Choose for me”,
          it compares the first {SHORTLIST_SIZE} available results at each branch. Prices for items sold by weight may vary.
        </p>
      </section>

      <div className="optimisation-results">
        <section className="optimisation-stores" aria-labelledby="optimisation-plan">
          <h2 id="optimisation-plan">{groups.length ? "Where to shop" : "No products found"}</h2>
          {groups.map((store) => (
            <article className="optimisation-panel optimisation-store" key={store.key}>
              <div className="optimisation-store-heading">
                <div>
                  <h3>{store.name}</h3>
                  {store.address && <p>{store.address}</p>}
                </div>
                <strong>{formatPrice(store.totalCents)}</strong>
              </div>
              <ProductList items={store.items} />
            </article>
          ))}

          {missing.length > 0 && (
            <section className="optimisation-panel optimisation-missing" aria-labelledby="optimisation-missing">
              <h2 id="optimisation-missing">Items without a recommendation</h2>
              <ul>
                {missing.map(({ key, query, count, reason }) => (
                  <li key={key}>
                    {query}{count > 1 && ` × ${count}`}
                    {reason === "selection-unavailable" && " · Chosen product unavailable"}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </section>

        {branches.length > 1 && (
          <section className="optimisation-panel optimisation-comparison" aria-labelledby="optimisation-comparison">
            <h2 id="optimisation-comparison">Shop at one store</h2>
            {branches.map((store) => (
              <details className="optimisation-option" key={store.key}>
                <summary>
                  <span>
                    {store.name}
                    <small className="optimisation-note optimisation-coverage">
                      {store.hasResults ? `${store.itemCount} of ${requestedCount} items found` : "No store results"}
                    </small>
                  </span>
                  {store.itemCount > 0 && (
                    <span>
                      {formatPrice(store.totalCents)}
                      {store.itemCount < requestedCount && (
                        <small className="optimisation-note optimisation-coverage">Subtotal</small>
                      )}
                    </span>
                  )}
                </summary>
                {store.address && <p className="optimisation-note">{store.address}</p>}
                {store.items.length > 0 && <ProductList items={store.items} />}
              </details>
            ))}
          </section>
        )}
      </div>
    </>
  );
}

export default function Optimisation() {
  const { items, stores, canCompare, catalog, error, retry } = useBasketCatalog();
  const entering = useNavigationType() === "PUSH";

  const [showIntro, setShowIntro] = useState(
    entering && canCompare
  );
  const [selections] = useProductSelections(items);
  const [memberships, setMembership] = useMembershipPrices();
  const basket = useMemo(
    () => catalog ? buildBasket(discountedCatalog(catalog, memberships), selections) : null,
    [catalog, selections, memberships],
  );
  useEffect(() => {
    if (!showIntro) return;

    const timer = setTimeout(() => {
      setShowIntro(false);
    }, 500);

    return () => clearTimeout(timer);
  }, [showIntro]);


  const loading =
    entering &&
    canCompare &&
    !error &&
    (showIntro || !basket);
  const chains = Object.keys(MEMBER_PRICE_LABELS).filter((chain) => stores.some((store) => store.chain === chain));
  const requestedCount = items.reduce((total, item) => total + item.count, 0);

  return (
    <main className="page optimisation-page">
      <Link className="button secondary optimisation-back" to={canCompare ? "/product-selection" : "/list"}>
        <span aria-hidden="true">←</span> {canCompare ? "Edit product choices" : "Back to shopping list"}
      </Link>
      {loading ? (
        <div className="optimisation-loader" role="status">
          Optimising your basket…
        </div>
      ) : (
        <>
          <div className="page-heading">
            <h1>Basket optimisation</h1>
            <p>Compare your shopping list across your chosen supermarkets.</p>
          </div>

          {!canCompare && (
            <section className="optimisation-panel">
              <h2>Get your basket ready</h2>
              {!items.length && <p>Add items to your shopping list to compare prices.</p>}
              {!stores.length && (
                <>
                  <p>Choose at least one supermarket to compare.</p>
                  <Link className="button" to="/stores" state={{ from: "/list" }}>Choose supermarkets</Link>
                </>
              )}
            </section>
          )}
          {canCompare && !basket && !error && (
            <div className="optimisation-panel" role="status">Comparing store prices…</div>
          )}
          {error && (
            <section className="optimisation-panel">
              <p role="alert">{error}</p>
              <button type="button" onClick={retry}>Try again</button>
            </section>
          )}
            {basket && (
              <BasketResults
                basket={basket}
                requestedCount={requestedCount}
                chains={chains}
                memberships={memberships}
                setMembership={setMembership}
              />
            )}
        </>
      )}
    </main>
    
  );
}