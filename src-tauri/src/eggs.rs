use crate::models::EggSign;

pub const ACTIVITIES: [&str; 4] = ["walk", "bike", "moto", "drive"];

/// 彩蛋路牌：完成一段轨迹后按轨迹特征确定性地抽取一块。
pub const EGGS: [EggSign; 12] = [
    EggSign { id: "wind", title: "此路有风", subtitle: "风从山海来，也从你身后赶来", tone: "forest" },
    EggSign { id: "slow", title: "慢慢走，别急", subtitle: "路上的风景不会催你", tone: "clay" },
    EggSign { id: "detour", title: "绕路的人", subtitle: "多走的那一段，往往最记得住", tone: "amber" },
    EggSign { id: "sunset", title: "赶上了日落", subtitle: "今天的光，刚好落在肩上", tone: "clay" },
    EggSign { id: "night", title: "夜行侠", subtitle: "城市睡了，路还醒着", tone: "indigo" },
    EggSign { id: "rain", title: "淋过一场雨", subtitle: "雨停之后，路会亮一点", tone: "indigo" },
    EggSign { id: "corner", title: "拐角有惊喜", subtitle: "不设目的地的出发，最容易遇见", tone: "amber" },
    EggSign { id: "mountain", title: "向山而行", subtitle: "山不过来，你就过去", tone: "forest" },
    EggSign { id: "river", title: "沿河一段", subtitle: "水走多远，你就走多远", tone: "forest" },
    EggSign { id: "ordinary", title: "寻常一天", subtitle: "普通的路，也值得被收藏", tone: "clay" },
    EggSign { id: "long", title: "长路当歌", subtitle: "把里程走成自己的故事", tone: "amber" },
    EggSign { id: "home", title: "归途", subtitle: "所有的出发，都为了回来", tone: "forest" },
];

pub fn is_valid_activity(activity: &str) -> bool {
    ACTIVITIES.contains(&activity)
}

pub fn pick_egg(id: &str, activity: &str, distance_m: f64) -> Option<&'static EggSign> {
    if distance_m < 200.0 {
        return None;
    }
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in format!("{id}:{activity}:{:.0}", distance_m / 100.0).as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    Some(&EGGS[(hash as usize) % EGGS.len()])
}
