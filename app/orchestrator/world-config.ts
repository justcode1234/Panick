export const desks = {
  master: { label: "Master", x: 1, y: 3, color: 0xf6a366 },
  research: { label: "Research", x: 2, y: 1, color: 0xb798f8 },
  memory: { label: "Memory", x: 5, y: 1, color: 0x7ee4c2 },
  build: { label: "Design & Build", x: 7, y: 1, color: 0xffcf66 },
  qa: { label: "QA", x: 8, y: 3, color: 0xffa29f },
  payments: { label: "Payments", x: 7, y: 5, color: 0x91b7ff },
  inventory: { label: "Inventory", x: 3, y: 5, color: 0xffb571 },
} as const;

export type Desk = keyof typeof desks;
export const deskIds = Object.keys(desks) as Desk[];
export type WorldControls = { walk: (desk: Desk) => void };
