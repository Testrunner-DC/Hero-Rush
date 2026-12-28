// 301.36. Match the canonical catalog names, independently of the display language.
// "Destroyer" (Drax) contains 毁灭 in Chinese but does not include "Doom".
export const isDoombot = (name: string) => name.includes("毁灭机器人");
export const isDoctorDoom = (name: string) => name.includes("毁灭博士");
export const hasDoom = (name: string) => isDoctorDoom(name) || isDoombot(name);
export const isBotOrBuster = (name: string) => isDoombot(name) || name.includes("反浩克装甲");
