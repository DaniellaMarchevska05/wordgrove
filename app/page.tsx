import { InterfaceLanguageProvider } from "./ui/i18n/provider";
import Wordgrove from "./ui/wordgrove";
export default function Page() {
  return (
    <InterfaceLanguageProvider>
      <Wordgrove />
    </InterfaceLanguageProvider>
  );
}
