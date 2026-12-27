import { useLocale } from "../i18n/locale";
import { attributeLabel } from "../i18n/deck";
/**
 * FilterSidebar — MSA-style left filter sidebar
 *
 * Vertical layout with color dot buttons, small button groups for type/level/rarity/package.
 * Light theme, used in both CardSearchPage and DeckBuilderPage.
 *
 * Supports 战力 and 距离 range filters (P1).
 *
 * When multiSelect=true (DeckBuilder):
 *   - Type section is hidden
 *   - Color / Level / Rarity become multi-select toggle groups
 *   - Section titles show selected counts
 *   - "全选" button clears the selection array (shows all)
 */

import { useMemo } from "react";
import type { CardDatabase } from "../types/card";

export type SortBy = "deck_order" | "card_no" | "cost" | "power" | "name";

export interface FilterState {
  search: string;
  filterType: number | "all";
  filterAttr: number | "all";
  filterRarity: number | "all";
  filterCost: number | "all";
  filterPackage: string | "all";
  sortBy: SortBy;
  powerMin: number | "all";
  powerMax: number | "all";
  distanceMin: number | "all";
  distanceMax: number | "all";
  /** Multi-select: attribute ids (empty = show all). Used when multiSelect=true. */
  selectedAttrs: number[];
  /** Multi-select: rarity ids (empty = show all). Used when multiSelect=true. */
  selectedRarities: number[];
  /** Multi-select: cost values (empty = show all). Used when multiSelect=true. */
  selectedCosts: number[];
}

export const DEFAULT_FILTERS: FilterState = {
  search: "",
  filterType: "all",
  filterAttr: "all",
  filterRarity: "all",
  filterCost: "all",
  filterPackage: "all",
  sortBy: "deck_order",
  powerMin: "all",
  powerMax: "all",
  distanceMin: "all",
  distanceMax: "all",
  selectedAttrs: [],
  selectedRarities: [],
  selectedCosts: [],
};

interface Props {
  db: CardDatabase;
  state: FilterState;
  onChange: (patch: Partial<FilterState>) => void;
  onReset: () => void;
  resultCount: number;
  compact?: boolean;
  /** When true, skip rendering the search box + result count row. Used when the parent renders search externally. */
  hideSearch?: boolean;
  /** When true, enable multi-select for color/level/rarity filters. Hides type section. */
  multiSelect?: boolean;
}


export interface PackageOption {
  value: string;
  label: string;
  title: string;
}

export function getPackageOptions(db: CardDatabase): PackageOption[] {
  const fullNames = db.packages || [];
  const codes = [...new Set(db.cards.map((card) => card.package_short))]
    .filter((code): code is string => typeof code === "string" && code.length > 0)
    .sort((left, right) => left.localeCompare(right));

  return codes.map((code) => {
    const fullName = fullNames.find((name) => name === code || name.startsWith(`${code} `));
    return { value: code, label: code, title: fullName || code };
  });
}

export function getCostOptions(db: CardDatabase): number[] {
  return [...new Set(db.cards.map((card) => card.cost))]
    .filter((cost): cost is number => typeof cost === "number" && Number.isFinite(cost))
    .sort((left, right) => left - right);
}

export default function FilterSidebar({
  db,
  state,
  onChange,
  onReset,
  compact = false,
  hideSearch = false,
  multiSelect = false,
}: Props) {
  const { locale, t } = useLocale();
  const SORT_LABELS: Record<SortBy, string> = {
    deck_order: t("Deck order", "构筑顺序", "ลำดับในเด็ค"),
    card_no: t("Number", "编号", "หมายเลข"),
    cost: t("Level", "等级", "เลเวล"),
    power: t("Power", "战力", "พลัง"),
    name: t("Name", "名称", "ชื่อ"),
  };
  const {
    search,
    filterType,
    filterAttr,
    filterRarity,
    filterCost,
    filterPackage,
    sortBy,
    powerMin,
    powerMax,
    distanceMin,
    distanceMax,
    selectedAttrs,
    selectedRarities,
    selectedCosts,
  } = state;

  const packageOptions = useMemo(() => getPackageOptions(db), [db]);
  const costOptions = useMemo(() => getCostOptions(db), [db]);

  const sectionTitle = compact
    ? "text-[11px] text-stone-500 font-semibold uppercase tracking-wide mb-1.5"
    : "text-xs text-stone-500 font-semibold uppercase tracking-wide mb-2";
  const btnBase = compact ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-0.5 text-xs";

  /** Parse input value: empty → "all", otherwise parseInt. */
  const parseRangeValue = (v: string): number | "all" => {
    if (v.trim() === "") return "all";
    const n = parseInt(v, 10);
    return isNaN(n) ? "all" : n;
  };

  /** Toggle a value in/out of an array (multi-select helper). */
  const toggleIn = (arr: number[], val: number): number[] =>
    arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val];

  return (
    <div className={compact ? "grid grid-cols-2 gap-x-3 gap-y-2" : "space-y-4"}>
      {/* ── Search box ───────────────────────────────────────── */}
      {!hideSearch && (
        <div className="relative">
          <svg
            className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-stone-400 pointer-events-none"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M16.5 10.5a6 6 0 11-12 0 6 6 0 0112 0z" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => onChange({ search: e.target.value })}
            placeholder={t("Name, number, effect…", "搜索卡名/编号/效果...", "ชื่อ หมายเลข เอฟเฟกต์…")}
            className="w-full bg-white border border-stone-200 rounded text-sm text-stone-700 placeholder-stone-400 pl-8 pr-3 py-2 focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 transition"
          />
        </div>
      )}

      {/* ── Sort ─────────────────────────────────────────────── */}
      <div>
        <p className={sectionTitle}>{t("Sort", "排序", "เรียงตาม")}</p>
        <div className="flex flex-wrap gap-1">
          {(Object.keys(SORT_LABELS) as SortBy[]).map((s) => (
            <button
              key={s}
              onClick={() => onChange({ sortBy: s })}
              className={`${btnBase} rounded transition ${
                sortBy === s
                  ? "bg-red-500 text-white"
                  : "bg-stone-100 text-stone-500 hover:text-stone-700 hover:bg-stone-200"
              }`}
            >
              {SORT_LABELS[s]}
            </button>
          ))}
        </div>
      </div>

      {/* ── Color (attribute) — dot buttons ──────────────────── */}
      <div>
        <p className={sectionTitle}>
          {t("Color", "颜色", "สี")}{multiSelect && selectedAttrs.length > 0 ? ` (${selectedAttrs.length})` : ""}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {multiSelect ? (
            <>
              <button
                onClick={() => onChange({ selectedAttrs: [] })}
                className={`w-6 h-6 rounded-full border-2 transition flex items-center justify-center text-[10px] font-bold ${
                  selectedAttrs.length === 0
                    ? "border-stone-800 text-stone-800"
                    : "border-transparent text-stone-500 hover:text-stone-700"
                } bg-stone-300`}
                title={t("Any", "全选", "ทั้งหมด")}
              >
                {t("All", "全", "ทุกสี")}
              </button>
              {Object.entries(db.attributes).map(([k, v]) => {
                const isSelected = selectedAttrs.includes(Number(k));
                return (
                  <button
                    key={k}
                    onClick={() => onChange({ selectedAttrs: toggleIn(selectedAttrs, Number(k)) })}
                    className={`w-6 h-6 rounded-full border-2 transition ${
                      isSelected ? "border-stone-800 scale-110" : "border-transparent hover:scale-105"
                    }`}
                    style={{ backgroundColor: v.color }}
                    title={attributeLabel(v.name, locale)}
                  />
                );
              })}
            </>
          ) : (
            <>
              <button
                onClick={() => onChange({ filterAttr: "all" })}
                className={`w-6 h-6 rounded-full border-2 transition flex items-center justify-center text-[10px] font-bold ${
                  filterAttr === "all"
                    ? "border-stone-800 text-stone-800"
                    : "border-transparent text-stone-500 hover:text-stone-700"
                } bg-stone-300`}
                title={t("All", "全部", "ทั้งหมด")}
              >
                {t("All", "全", "ทุกสี")}
              </button>
              {Object.entries(db.attributes).map(([k, v]) => (
                <button
                  key={k}
                  onClick={() => onChange({ filterAttr: Number(k) })}
                  className={`w-6 h-6 rounded-full border-2 transition ${
                    filterAttr === Number(k) ? "border-stone-800 scale-110" : "border-transparent hover:scale-105"
                  }`}
                  style={{ backgroundColor: v.color }}
                  title={attributeLabel(v.name, locale)}
                />
              ))}
            </>
          )}
        </div>
      </div>

      {/* ── Type ─────────────────────────────────────────────── */}
      {/* Hidden when multiSelect is enabled (DeckBuilder mode) */}
      {!multiSelect && (
        <div>
          <p className={sectionTitle}>{t("Type", "类型", "ประเภท")}</p>
          <div className="flex flex-wrap gap-1">
            {([
              { v: "all", l: t("All", "全部", "ทั้งหมด") },
              { v: "1", l: t("Character", "角色", "ตัวละคร") },
              { v: "2", l: t("Rush Point", "冲击", "รัชพอยต์") },
            ] as const).map((opt) => (
              <button
                key={opt.v}
                onClick={() => onChange({ filterType: opt.v === "all" ? "all" : Number(opt.v) })}
                className={`${btnBase} rounded transition ${
                  String(filterType) === opt.v
                    ? "bg-red-500 text-white"
                    : "bg-stone-100 text-stone-500 hover:text-stone-700 hover:bg-stone-200"
                }`}
              >
                {opt.l}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Level (cost) ─────────────────────────────────────── */}
      <div>
        <p className={sectionTitle}>
          {t("Level", "等级", "เลเวล")}{multiSelect && selectedCosts.length > 0 ? ` (${selectedCosts.length})` : ""}
        </p>
        <div className="flex flex-wrap gap-1">
          {multiSelect ? (
            <>
              <button
                onClick={() => onChange({ selectedCosts: [] })}
                className={`${btnBase} rounded transition ${
                  selectedCosts.length === 0
                    ? "bg-red-500 text-white"
                    : "bg-stone-100 text-stone-500 hover:text-stone-700 hover:bg-stone-200"
                }`}
              >
                {t("Any", "全选", "ทั้งหมด")}
              </button>
              {costOptions.map((v) => {
                const isSelected = selectedCosts.includes(v);
                return (
                  <button
                    key={v}
                    onClick={() => onChange({ selectedCosts: toggleIn(selectedCosts, v) })}
                    className={`${btnBase} rounded transition ${
                      isSelected
                        ? "bg-red-500 text-white"
                        : "bg-stone-100 text-stone-500 hover:text-stone-700 hover:bg-stone-200"
                    }`}
                  >
                    Lv{v}
                  </button>
                );
              })}
            </>
          ) : (
            (["all", ...costOptions] as const).map((v) => (
              <button
                key={v}
                onClick={() => onChange({ filterCost: v })}
                className={`${btnBase} rounded transition ${
                  filterCost === v
                    ? "bg-red-500 text-white"
                    : "bg-stone-100 text-stone-500 hover:text-stone-700 hover:bg-stone-200"
                }`}
              >
                {v === "all" ? t("All", "全部", "ทั้งหมด") : `Lv${v}`}
              </button>
            ))
          )}
        </div>
      </div>

      {/* ── Rarity ───────────────────────────────────────────── */}
      <div>
        <p className={sectionTitle}>
          {t("Rarity", "稀有度", "ความหายาก")}{multiSelect && selectedRarities.length > 0 ? ` (${selectedRarities.length})` : ""}
        </p>
        <div className="flex flex-wrap gap-1">
          {multiSelect ? (
            <>
              <button
                onClick={() => onChange({ selectedRarities: [] })}
                className={`${btnBase} rounded transition ${
                  selectedRarities.length === 0
                    ? "bg-red-500 text-white"
                    : "bg-stone-100 text-stone-500 hover:text-stone-700 hover:bg-stone-200"
                }`}
              >
                {t("Any", "全选", "ทั้งหมด")}
              </button>
              {Object.entries(db.rarities)
                .sort(([, a], [, b]) => {
                  const order = (code: string) =>
                    code === "N" ? 0 : code === "R" ? 1 : code === "SR" ? 2 : code === "SSR" ? 3 : code === "UR" ? 4 : code === "MR" ? 5 : 6;
                  return order(a.code) - order(b.code);
                })
                .map(([k, v]) => {
                  const isSelected = selectedRarities.includes(Number(k));
                  return (
                    <button
                      key={k}
                      onClick={() => onChange({ selectedRarities: toggleIn(selectedRarities, Number(k)) })}
                      className={`${btnBase} rounded transition border ${
                        isSelected
                          ? "text-white"
                          : "text-stone-500 hover:text-stone-700 bg-stone-100 border-stone-200"
                      }`}
                      style={
                        isSelected
                          ? { backgroundColor: v.color, borderColor: v.color }
                          : {}
                      }
                      title={locale === "zh" ? v.cn : v.code}
                    >
                      {v.code}
                    </button>
                  );
                })}
            </>
          ) : (
            <>
              <button
                onClick={() => onChange({ filterRarity: "all" })}
                className={`${btnBase} rounded transition ${
                  filterRarity === "all"
                    ? "bg-red-500 text-white"
                    : "bg-stone-100 text-stone-500 hover:text-stone-700 hover:bg-stone-200"
                }`}
              >
                {t("All", "全部", "ทั้งหมด")}
              </button>
              {Object.entries(db.rarities)
                .sort(([, a], [, b]) => {
                  const order = (code: string) =>
                    code === "N" ? 0 : code === "R" ? 1 : code === "SR" ? 2 : code === "SSR" ? 3 : code === "UR" ? 4 : code === "MR" ? 5 : 6;
                  return order(a.code) - order(b.code);
                })
                .map(([k, v]) => (
                  <button
                    key={k}
                    onClick={() => onChange({ filterRarity: Number(k) })}
                    className={`${btnBase} rounded transition border ${
                      filterRarity === Number(k)
                        ? "text-white"
                        : "text-stone-500 hover:text-stone-700 bg-stone-100 border-stone-200"
                    }`}
                    style={
                      filterRarity === Number(k)
                        ? { backgroundColor: v.color, borderColor: v.color }
                        : {}
                    }
                    title={locale === "zh" ? v.cn : v.code}
                  >
                    {v.code}
                  </button>
                ))}
            </>
          )}
        </div>
      </div>

      {/* ── Package ──────────────────────────────────────────── */}
      <div>
        <p className={sectionTitle}>{t("Set", "系列", "ชุด")}</p>
        <div className="flex flex-wrap gap-1">
          <button
            onClick={() => onChange({ filterPackage: "all" })}
            className={`${btnBase} rounded transition ${
              filterPackage === "all"
                ? "bg-red-500 text-white"
                : "bg-stone-100 text-stone-500 hover:text-stone-700 hover:bg-stone-200"
            }`}
          >
            {t("All", "全部", "ทั้งหมด")}
          </button>
          {packageOptions.map((pkg) => (
            <button
              key={pkg.value}
              title={locale === "zh" ? pkg.title : pkg.label}
              onClick={() => onChange({ filterPackage: pkg.value })}
              className={`${btnBase} rounded transition ${
                filterPackage === pkg.value
                  ? "bg-red-500 text-white"
                  : "bg-stone-100 text-stone-500 hover:text-stone-700 hover:bg-stone-200"
              }`}
            >
              {pkg.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── 战力 ────────────────────────────────────────── */}
      <div>
        <p className={sectionTitle}>{t("Power", "战力", "พลัง")}</p>
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            step={500}
            value={powerMin === "all" ? "" : powerMin}
            onChange={(e) => onChange({ powerMin: parseRangeValue(e.target.value) })}
            placeholder={t("Min", "最小", "ต่ำสุด")}
            className="w-[60px] bg-white border border-stone-200 rounded text-sm text-stone-700 placeholder-stone-400 px-2 py-1.5 focus:outline-none focus:border-red-400 focus:ring-1 focus:ring-red-100 transition"
          />
          <span className="text-stone-400 text-xs">—</span>
          <input
            type="number"
            step={500}
            value={powerMax === "all" ? "" : powerMax}
            onChange={(e) => onChange({ powerMax: parseRangeValue(e.target.value) })}
            placeholder={t("Max", "最大", "สูงสุด")}
            className="w-[60px] bg-white border border-stone-200 rounded text-sm text-stone-700 placeholder-stone-400 px-2 py-1.5 focus:outline-none focus:border-red-400 focus:ring-1 focus:ring-red-100 transition"
          />
        </div>
      </div>

      {/* ── 距离 ────────────────────────────────────────── */}
      <div>
        <p className={sectionTitle}>{t("Range", "距离", "ระยะ")}</p>
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            value={distanceMin === "all" ? "" : distanceMin}
            onChange={(e) => onChange({ distanceMin: parseRangeValue(e.target.value) })}
            placeholder={t("Min", "最小", "ต่ำสุด")}
            className="w-[60px] bg-white border border-stone-200 rounded text-sm text-stone-700 placeholder-stone-400 px-2 py-1.5 focus:outline-none focus:border-red-400 focus:ring-1 focus:ring-red-100 transition"
          />
          <span className="text-stone-400 text-xs">—</span>
          <input
            type="number"
            value={distanceMax === "all" ? "" : distanceMax}
            onChange={(e) => onChange({ distanceMax: parseRangeValue(e.target.value) })}
            placeholder={t("Max", "最大", "สูงสุด")}
            className="w-[60px] bg-white border border-stone-200 rounded text-sm text-stone-700 placeholder-stone-400 px-2 py-1.5 focus:outline-none focus:border-red-400 focus:ring-1 focus:ring-red-100 transition"
          />
        </div>
      </div>

      {/* ── Reset ────────────────────────────────────────────── */}
      <button
        onClick={onReset}
        className={`w-full text-xs text-stone-500 hover:text-red-600 py-1.5 border border-stone-200 rounded transition ${compact ? "col-span-2" : ""}`}
      >
        {t("Clear filters", "清除筛选", "ล้างตัวกรอง")}
      </button>
    </div>
  );
}
