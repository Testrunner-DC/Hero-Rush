import AppRoutes from "./app/AppRoutes";
import { CardCatalogProvider } from "./features/cards/CardCatalogProvider";

export default function App() {
  return <CardCatalogProvider><AppRoutes /></CardCatalogProvider>;
}
