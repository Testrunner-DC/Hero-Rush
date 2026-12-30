export type SupportConfig = {
  enabled: boolean;
  afdian: string;
  kofi: string;
};

// Project manager approval required. Public creator handles only, never credentials.
export const supportConfig: SupportConfig = {
  enabled: false,
  afdian: "",
  kofi: "",
};
