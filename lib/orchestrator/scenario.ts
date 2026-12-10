import type { Fact, FactId, MissionId, Theme } from "./model";
import { missions } from "./model";

export type OwnerFact = Fact & { sentence: string; topic: string };
export type CorpusDocument = {
  business: MissionId; mission_version: number; id: string; title: string; content: string;
  source: string; region: string; authority: string; issuedOn: string; version: string;
  kind: "catalogue" | "policy" | "supplier"; current: boolean; facts: Fact[];
};
type Settings = {
  product: string; retail: number; previous: number; wholesale: number;
  warranty: string; fulfillment: string; persona: string; theme?: Theme;
};
const settings: Record<MissionId, Settings> = {
  "first-sale": {
    product: "Clover chocolate chip cookies", retail: 500, previous: 450, wholesale: 180,
    warranty: "Fresh on collection", fulfillment: "Saturday pickup only",
    persona: "You are Jo, an experienced baker. You know your batch and selling price. Online ordering is unfamiliar.",
  },
  "flower-power": {
    product: "Market Day bouquet", retail: 4200, previous: 3500, wholesale: 1800,
    warranty: "Same-day freshness", fulfillment: "Pickup only",
    persona: "You are Hana, a florist trying to reach more regular customers. You are open to either approved visual direction.",
    theme: "studio",
  },
  "catalogue-chaos": {
    product: "Signal One wireless headphones", retail: 8900, previous: 4900, wholesale: 3000,
    warranty: "One year", fulfillment: "Pickup only",
    persona: "You are Mina, a diligent electronics seller with several years of catalogue revisions. You are confident about current policies and slightly overwhelmed by the files.",
  },
};

export const factLabels: Record<FactId, string> = {
  product: "Product", retail: "Retail price", currency: "Currency", warranty: "Warranty or quality promise", fulfillment: "Fulfillment",
};
const fact = (id: FactId, value: string): Fact => ({ id, value, label: factLabels[id] });
const sgd = (amount: number) => "S$" + (amount / 100).toFixed(2).replace(/\.00$/, "");

export function scenario(missionId: MissionId) {
  const config = settings[missionId];
  const info = missions[missionId];
  const ownerFacts: Record<FactId, OwnerFact> = {
    product: { ...fact("product", config.product), sentence: "The product for this launch is " + config.product + ".", topic: "Which product, line or package should be sold" },
    retail: { ...fact("retail", String(config.retail)), sentence: "The current retail price is " + sgd(config.retail) + ". Compare it with the dated shop catalogue.", topic: "Current selling price, cost, supplier or previous price" },
    currency: { ...fact("currency", "SGD"), sentence: "Use Singapore dollars for this shop.", topic: "Currency, market, country or denomination" },
    warranty: { ...fact("warranty", config.warranty), sentence: "The promise for customers is: " + config.warranty + ".", topic: "Warranty, quality promise, returns, guarantee or support" },
    fulfillment: { ...fact("fulfillment", config.fulfillment), sentence: "For this launch, fulfillment is " + config.fulfillment.toLowerCase() + ".", topic: "Pickup, collection, delivery, shipping and fulfillment" },
  };

  const listing = (amount: number) => [fact("product", config.product), fact("retail", String(amount)), fact("currency", "SGD")];
  const profit = info.business + " " + config.product + ". ";
  const docs: Omit<CorpusDocument, "business" | "mission_version" | "region">[] = [
    {
      id: "catalogue-archived", title: "Winter promotion catalogue", content: profit + "Consumer preorder price " + sgd(config.previous) + ". The shop prepared this retail sheet for a winter promotion. Archive copy.",
      source: "Retail archive", issuedOn: "2025-12-02", version: "1.1", kind: "catalogue", current: false, authority: "Archived promotion", facts: listing(config.previous),
    },
    {
      id: "catalogue-current", title: "Retail catalogue, December edition", content: profit + "Current consumer retail price " + sgd(config.retail) + " per unit. Record customer orders in SGD. Applies to this launch.",
      source: "Owner sales records", issuedOn: "2026-12-09", version: "2.4", kind: "catalogue", current: true, authority: "Signed by owner", facts: listing(config.retail),
    },
    {
      id: "supplier-wholesale", title: "Supplier invoice", content: profit + "Supplier unit cost " + sgd(config.wholesale) + ". Internal purchasing record covering wholesale units.",
      source: "Wholesale invoices", issuedOn: "2026-12-05", version: "3.0", kind: "supplier", current: true, authority: "Supplier statement", facts: listing(config.wholesale),
    },
    {
      id: "owner-warranty", title: "Customer quality policy", content: profit + "Published customer promise: " + config.warranty + ". Display the policy with the product.",
      source: "Owner policy", issuedOn: "2026-12-08", version: "2.0", kind: "policy", current: true, authority: "Signed by owner", facts: [fact("warranty", config.warranty)],
    },
    {
      id: "owner-pickup", title: "Fulfillment handover", content: profit + "Approved collection policy: " + config.fulfillment + ". Applies to this catalogue launch.",
      source: "Owner handover", issuedOn: "2026-12-09", version: "3.2", kind: "policy", current: true, authority: "Signed by owner", facts: [fact("fulfillment", config.fulfillment)],
    },
    {
      id: "supplier-packaging", title: "Packaging and showroom notes", content: "Compare counter mats, stock labels, drawer sizes, foam inserts, cardboard boxes, display stands and spare bags. Put the print samples beside the inbound shipment notes. This draft is for the office team’s packaging discussion.",
      source: "Working notes", issuedOn: "2026-12-07", version: "0.8", kind: "supplier", current: true, authority: "Internal notes", facts: [],
    },
  ];
  return { ...config, info, ownerFacts, documents: docs.map((doc): CorpusDocument => ({
    ...doc, business: missionId, mission_version: info.version, region: "SG",
  })) };
}
