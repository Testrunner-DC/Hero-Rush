import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const readPage = (name: string) => readFileSync(new URL(`../pages/${name}`, import.meta.url), "utf8");

describe("Legion12 reference workspace contracts", () => {
  it.each(["CardSearchPage.tsx", "DeckBuilderPage.tsx"])("keeps %s at full-card proportions without a battle layout switch", (page) => {
    const source = readPage(page);
    expect(source).toContain("aspect-[746/1041]");
    expect(source).not.toMatch(/746\/759|CompactCard|CardLayoutToggle|\bcompact=/);
  });

  it("keeps card search as archive toolbar, paged pool, and resident detail", () => {
    const source = readPage("CardSearchPage.tsx");
    expect(source).toContain("Card Archive");
    expect(source).toContain("全部类型");
    expect(source).toContain('aria-label={t("Card search results", "卡牌搜索结果", "ผลการค้นหาการ์ด")}');
    expect(source).toContain("matchesCardSearch(card, cardText(card), keyword, locale)");
    expect(source).toContain("<CardDetailSidebar");
    expect(source).toContain("<PaginationControls");
    expect(source).toContain("var(--msa-bg)");
    expect(source).toContain("<CardVariantImage");
    expect(source).toContain("onVariantChange={setSelectedCard}");
    expect(source).not.toContain('absolute left-1 top-1 grid h-6 min-w-6');
  });

  it("keeps the deck library split between plaza and local decks", () => {
    const source = readPage("DeckPlazaPage.tsx");
    expect(source).toContain('type LibraryTab = "plaza" | "mine"');
    expect(source).toContain('useState<LibraryTab>("plaza")');
    expect(source).toContain('(["plaza", "mine"] as LibraryTab[])');
    expect(source).toContain('>{t("Decks", "卡组", "เด็ค")}</h1>');
    expect(source).toContain("搜索卡组名称、作者或代表卡牌");
    expect(source).toContain("生成卡组图");
    expect(source).toContain("bannerCards");
    expect(source).toContain("<PaginationControls");
  });

  it("keeps deck building in persistent filter, pool, and deck columns", () => {
    const source = readPage("DeckBuilderPage.tsx");
    const filter = source.indexOf('>{t("Filter",');
    const pool = source.indexOf('>{t("Card Pool",');
    const deck = source.indexOf('>{t("Deck List",');
    expect(filter).toBeGreaterThan(-1);
    expect(pool).toBeGreaterThan(filter);
    expect(deck).toBeGreaterThan(pool);
    expect(source).toContain("onDoubleClick");
    expect(source).toContain("生成卡组图");
    expect(source).toContain('${t("Add", "增加", "เพิ่ม")} ${cardText(card).name}');
    expect(source).toContain("countDeckCardsWithExactName(mainDeck, cardMap, card.name)");
    expect(source).toContain("object-[center_28%]");
    expect(source).toContain("const detailCard = hoveredCard ?? selectedCard");
    expect(source).toContain('<LocalizedCardFace card={detailCard} intent="detail"');
    expect(source).toContain("grid-cols-[238px_minmax(420px,1fr)_350px]");
    expect(source).toContain("ORDINARY_CARD_VARIANT_ACCESS");
    expect(source).toContain("deckEligibleVariant");
    expect(source).toContain("lockedToLowest");
  });
});
