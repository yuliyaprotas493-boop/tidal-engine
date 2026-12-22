// Exact source strings supplied to wgpu, shared by the standalone WGSL gate.
pub(super) const SKY_WGSL: &str = include_str!("../shaders/sky.wgsl");
pub(super) const TERRAIN_WGSL: &str = concat!(include_str!("../shaders/display_relief.wgsl"),"\n",include_str!("../shaders/terrain_material.wgsl"));
pub(super) const WATER_WGSL: &str = include_str!("../shaders/water.wgsl");
pub(super) const GRASS_WGSL: &str = include_str!("../shaders/grass.wgsl");
pub(super) const ATMOSPHERE_WGSL: &str = concat!(include_str!("../shaders/display_relief.wgsl"),"\n",include_str!("../shaders/atmosphere.wgsl"));
pub(super) const NIGHT_LANES_WGSL: &str = include_str!("../shaders/night_lanes.wgsl");
pub(super) const SHADOW_WGSL: &str = concat!(include_str!("../shaders/display_relief.wgsl"),"\n",include_str!("../shaders/shadow.wgsl"));
