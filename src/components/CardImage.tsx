import {
  useEffect,
  useState,
  type ImgHTMLAttributes,
} from "react";
import {
  cachedCardAssets,
  CARD_IMAGE_PLACEHOLDER,
  faceLanguageFor,
  markCardAssetLoaded,
  nextCardAssets,
  resolveCardAssetsForDisplay,
  type CardAssetCandidate,
  type CardImageIntent,
  type FaceLanguage,
} from "../lib/cardAssets";
import { useLocale } from "../i18n/locale";

import "./CardImage.css";

interface CardImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  cardId: string;
  legacyUrl?: string;
  intent?: CardImageIntent;
}

export default function CardImage(props: CardImageProps) {
  const { locale } = useLocale();
  const faceLanguage = faceLanguageFor(locale);
  const key = JSON.stringify([props.cardId, props.legacyUrl, props.intent, faceLanguage]);
  return <PrintImage key={key} {...props} faceLanguage={faceLanguage} />;
}

const pending: CardAssetCandidate = { kind: "placeholder", url: CARD_IMAGE_PLACEHOLDER };

function PrintImage({
  cardId,
  legacyUrl,
  intent = "thumb",
  faceLanguage,
  loading,
  decoding = "async",
  onError,
  onLoad,
  ...imageProps
}: CardImageProps & { faceLanguage: FaceLanguage }) {
  const [initial] = useState(() => cachedCardAssets(cardId, legacyUrl, intent, faceLanguage));
  const [sources, setSources] = useState(initial);

  useEffect(() => {
    if (initial) return;
    return resolveCardAssetsForDisplay(cardId, legacyUrl, intent, faceLanguage, setSources);
  }, [initial, cardId, legacyUrl, intent, faceLanguage]);

  const active = sources?.[0] ?? pending;
  return (
    <img
      key={active.url}
      {...imageProps}
      src={active.url}
      loading={loading ?? (intent === "thumb" ? "lazy" : undefined)}
      decoding={decoding}
      data-card-asset-source={active.kind}
      data-face-pending={!sources || undefined}
      data-art-only={active.artOnly}
      data-face-language={active.artOnly ? undefined : active.faceLanguage ?? (active.kind === "legacy" ? "zh" : undefined)}
      onLoad={(event) => {
        if (!sources) return;
        markCardAssetLoaded(active);
        onLoad?.(event);
      }}
      onError={(event) => {
        if (!sources) return;
        const next = nextCardAssets(sources);
        setSources(current => current === sources ? next : current);
        onError?.(event);
      }}
    />
  );
}
