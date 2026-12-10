"use client";

import { useState } from "react";
import { money, type Checkout, type Shop } from "../../lib/orchestrator/model";

export default function Storefront({ shop, revision, approved, checkout, practice }: {
  shop: Shop; revision: number; approved: boolean; checkout: Checkout | null; practice: boolean;
}) {
  const [details, setDetails] = useState(false);
  return <article className={"agency-shop " + (shop.theme === "midnight" ? "shop-midnight" : "")}>
    <header><span>{practice ? "Manual preview" : approved ? "Approved shop" : "Draft shop"} · R{revision}</span><strong>{shop.title}</strong></header>
    <div className="agency-shop-body">
      <div className="shop-art" aria-hidden="true"><i /><i /><i /></div>
      <div>
        <h3>{shop.headline}</h3><p>{shop.product}</p>
        <strong>{money(shop.priceMinor, shop.currency)}</strong>
        <button type="button" className="agency-button outline" aria-expanded={details} onClick={() => setDetails(!details)}>{details ? "Hide details" : "View product details"}</button>
      </div>
    </div>
    {details && <div className="shop-details"><p>{shop.description}</p>
      <p>{shop.warranty || "Customer promise awaiting review"}</p><p>{shop.fulfillment || "Collection details awaiting review"}</p>
    </div>}
    {approved && checkout?.url && checkout.status === "open" && <p className="shop-details"><a className="agency-button" href={checkout.url}>Buy in Stripe sandbox</a></p>}
  </article>;
}
