import ShopPage from "./view";
export default async function ShopRoute({ params }: { params: Promise<{ id: string }> }) {
  return <ShopPage id={(await params).id} />;
}
