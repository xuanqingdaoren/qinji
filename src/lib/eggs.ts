import type { EggSign } from "../types";

export const EGG_SIGNS: EggSign[] = [
  { id: "wind", title: "此路有风", subtitle: "风从山海来，也从你身后赶来", tone: "forest" },
  { id: "slow", title: "慢慢走，别急", subtitle: "路上的风景不会催你", tone: "clay" },
  { id: "detour", title: "绕路的人", subtitle: "多走的那一段，往往最记得住", tone: "amber" },
  { id: "sunset", title: "赶上了日落", subtitle: "今天的光，刚好落在肩上", tone: "clay" },
  { id: "night", title: "夜行侠", subtitle: "城市睡了，路还醒着", tone: "indigo" },
  { id: "rain", title: "淋过一场雨", subtitle: "雨停之后，路会亮一点", tone: "indigo" },
  { id: "corner", title: "拐角有惊喜", subtitle: "不设目的地的出发，最容易遇见", tone: "amber" },
  { id: "mountain", title: "向山而行", subtitle: "山不过来，你就过去", tone: "forest" },
  { id: "river", title: "沿河一段", subtitle: "水走多远，你就走多远", tone: "forest" },
  { id: "ordinary", title: "寻常一天", subtitle: "普通的路，也值得被收藏", tone: "clay" },
  { id: "long", title: "长路当歌", subtitle: "把里程走成自己的故事", tone: "amber" },
  { id: "home", title: "归途", subtitle: "所有的出发，都为了回来", tone: "forest" },
];

export function findEgg(id: string | null | undefined): EggSign | null {
  if (!id) return null;
  return EGG_SIGNS.find((egg) => egg.id === id) ?? null;
}
