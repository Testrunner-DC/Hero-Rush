import AppRoutes from "./app/AppRoutes";
import { CardCatalogProvider } from "./features/cards/CardCatalogProvider";
import { DeckWorkspaceProvider } from "./features/decks/DeckWorkspaceProvider";

export default function App() {
  return <CardCatalogProvider><DeckWorkspaceProvider><AppRoutes /></DeckWorkspaceProvider></CardCatalogProvider>;
}
