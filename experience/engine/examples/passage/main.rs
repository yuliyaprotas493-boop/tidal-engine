#![cfg(target_arch = "wasm32")]
mod bark;
mod bird;
#[path = "../../src/geo_surface.rs"]
mod geo_surface;
mod visible;
mod wood;
use geo_surface::{GpuRaster, Grid, Rows, Samples};
use wasm_bindgen::prelude::*;
use wgpu::*;
const DEM: Grid = Grid {
    bounds: [24.947, 58.459, 25.025, 58.499],
    width: 896,
    height: 896,
    rows: Rows::SouthFirst,
    samples: Samples::Elevation {
        metres_per_code: 0.047,
        zero_m: 15.8,
        datum: "EH2000",
    },
    nodata: None,
};
const ESA: Grid = Grid {
    bounds: [24.922, 58.458, 25.060, 58.529],
    width: 1656,
    height: 852,
    rows: Rows::NorthFirst,
    samples: Samples::Class,
    nodata: Some(0),
};
fn err(e: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&e.to_string())
}
#[wasm_bindgen]
pub struct GroundPass {
    config: SurfaceConfiguration,
    surface: Surface<'static>,
    dev: Device,
    q: Queue,
    pipe: RenderPipeline,
    group: BindGroup,
    skyp: RenderPipeline,
    skyg: BindGroup,
    lut: Texture,
    uniform: Buffer,
    woodland: wood::Wood,
    lost: std::sync::Arc<std::sync::atomic::AtomicBool>,
    bird: Option<bird::Bird>,
    module: ShaderModule,
    format: TextureFormat,
    sampler: Sampler,
    depth: TextureView,
    w: u32,
    h: u32,
}
/// Acquire one surface and device before downloading public world layers. In particular,
/// a browser exposing navigator.gpu but no adapter does not fetch the whole study.
#[wasm_bindgen]
pub struct SurveyDevice {
    surface: Surface<'static>,
    dev: Device,
    queue: Queue,
    config: SurfaceConfiguration,
}
#[wasm_bindgen]
pub async fn acquire_survey_device(canvas: web_sys::HtmlCanvasElement) -> Result<SurveyDevice, JsValue> {
    let w = canvas.width();
    let h = canvas.height();
    if w == 0 || h == 0 {
        return Err(err("Empty viewport"));
    };
    let mut opts = InstanceDescriptor::new_without_display_handle();
    opts.backends = Backends::BROWSER_WEBGPU;
    let instance = Instance::new(opts);
    let surface = instance
        .create_surface(SurfaceTarget::Canvas(canvas))
        .map_err(err)?;
    let adapter = instance
        .request_adapter(&RequestAdapterOptions {
            compatible_surface: Some(&surface),
            ..Default::default()
        })
        .await
        .map_err(err)?;
    let (dev, q) = adapter
        .request_device(&DeviceDescriptor {
            label: Some("Single GeoSurface renderer"),
            required_limits: Limits::downlevel_webgl2_defaults().using_resolution(adapter.limits()),
            ..Default::default()
        })
        .await
        .map_err(err)?;
    let config = surface
        .get_default_config(&adapter, w, h)
        .ok_or_else(|| err("No surface config"))?;
    surface.configure(&dev, &config);
    Ok(SurveyDevice { surface, dev, queue: q, config })
}
#[wasm_bindgen]
impl SurveyDevice {
    pub fn upload(self, height: &[u8], water: &[u8], land: &[u8], material: &[u8], crowns: &[u8], grain: &[u8]) -> Result<GroundPass, JsValue> {
        let dev = self.dev.clone();
        let result = prepare_survey_pass(self.surface, self.dev, self.queue, self.config, height, water, land, material, crowns, grain);
        if result.is_err() { dev.destroy(); }
        result
    }
    pub fn cancel(self) { self.dev.destroy(); }
}

/// Original atomic entrance for other existing study clients; the playable browser can
/// instead gate on acquire_survey_device before it starts its public scene requests.
#[wasm_bindgen]
pub async fn open_survey_pilot(
    canvas: web_sys::HtmlCanvasElement,
    height: &[u8], water: &[u8], land: &[u8], material: &[u8], crowns: &[u8], grain: &[u8],
) -> Result<GroundPass, JsValue> {
    acquire_survey_device(canvas).await?.upload(height, water, land, material, crowns, grain)
}

/// Device and queue are owned handles to the host's existing WebGPU device.
/// Building the survey layer never requests a second adapter or device.
fn prepare_survey_pass(
    surface: Surface<'static>,
    dev: Device,
    q: Queue,
    config: SurfaceConfiguration,
    height: &[u8],
    water: &[u8],
    land: &[u8],
    material: &[u8],
    crowns: &[u8],
    grain: &[u8],
) -> Result<GroundPass, JsValue> {
    let (w, h) = (config.width, config.height);
    let d = GpuRaster::upload(&dev, &q, DEM, height).map_err(err)?;
    let classes = GpuRaster::upload(&dev, &q, ESA, land).map_err(err)?;
    let bank = GpuRaster::upload(
        &dev,
        &q,
        Grid {
            samples: Samples::Class,
            ..DEM
        },
        water,
    )
    .map_err(err)?;
    let depth = depth_view(&dev,w,h);
    let module = dev.create_shader_module(ShaderModuleDescriptor {
        label: Some("5m Riisa measured surface"),
        source: ShaderSource::Wgsl(include_str!("terrain.wgsl").into()),
    });
    let srgb_toggle = [(
        "SRGB_ATTACHMENT",
        if matches!(
            config.format,
            TextureFormat::Bgra8UnormSrgb | TextureFormat::Rgba8UnormSrgb
        ) {
            1.0
        } else {
            0.0
        },
    )];
    let pipe = dev.create_render_pipeline(&RenderPipelineDescriptor {
        label: None,
        layout: None,
        vertex: VertexState {
            module: &module,
            entry_point: Some("terrain_vs"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(FragmentState {
            module: &module,
            entry_point: Some("terrain_fs"),
            targets: &[Some(ColorTargetState {
                format: config.format,
                blend: None,
                write_mask: ColorWrites::ALL,
            })],
            compilation_options: PipelineCompilationOptions {
                constants: &srgb_toggle,
                ..Default::default()
            },
        }),
        primitive: PrimitiveState {
            topology: PrimitiveTopology::TriangleStrip,
            ..Default::default()
        },
        depth_stencil: Some(DepthStencilState {
            format: TextureFormat::Depth24Plus,
            depth_write_enabled: Some(true),
            depth_compare: Some(CompareFunction::Less),
            stencil: Default::default(),
            bias: Default::default(),
        }),
        multisample: Default::default(),
        multiview_mask: None,
        cache: None,
    });
    let uniform = dev.create_buffer(&BufferDescriptor {
        label: Some("Published camera snapshot"),
        size: 240,
        usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let size = 1536u32;
    if material.len() != size as usize * size as usize * 4 {
        return Err(err("Atlas size mismatch"));
    }
    let make = |label, ww, hh, mips| {
        dev.create_texture(&TextureDescriptor {
            label: Some(label),
            size: Extent3d {
                width: ww,
                height: hh,
                depth_or_array_layers: 1,
            },
            mip_level_count: mips,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: TextureFormat::Rgba8Unorm,
            usage: TextureUsages::COPY_DST | TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        })
    };
    let lut = make("Production sky radiance", 48, 32, 1);
    let atlas = make("Shared surface / cloud atlas", size, size, 11);
    let mut image = std::borrow::Cow::Borrowed(material);
    let mut len = size;
    for level in 0..11 {
        let mut dest = atlas.as_image_copy();
        dest.mip_level = level;
        q.write_texture(
            dest,
            &image,
            TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(len * 4),
                rows_per_image: None,
            },
            Extent3d {
                width: len,
                height: len,
                depth_or_array_layers: 1,
            },
        );
        if len == 1 {
            break;
        }
        let half = len / 2;
        let mut next = vec![0; half as usize * half as usize * 4];
        for y in 0..half {
            for x in 0..half {
                for c in 0..4 {
                    let at = ((2 * y * len + 2 * x) * 4 + c) as usize;
                    let row = 4 * len as usize;
                    next[((y * half + x) * 4 + c) as usize] = ((image[at] as u32
                        + image[at + 4] as u32
                        + image[at + row] as u32
                        + image[at + row + 4] as u32
                        + 2)
                        / 4) as u8;
                }
            }
        }
        len = half;
        image = std::borrow::Cow::Owned(next);
    }
    if grain.len() != 512 * 512 {
        return Err(err("Unexpected shared world grain"));
    }
    let noise = dev.create_texture(&TextureDescriptor {
        label: Some("Ground grain, same bytes as production woodland"),
        size: Extent3d {
            width: 512,
            height: 512,
            depth_or_array_layers: 1,
        },
        mip_level_count: 10,
        sample_count: 1,
        dimension: TextureDimension::D2,
        format: TextureFormat::R8Unorm,
        usage: TextureUsages::COPY_DST | TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let mut a = std::borrow::Cow::Borrowed(grain);
    let mut side = 512usize;
    for level in 0..10 {
        let mut dst = noise.as_image_copy();
        dst.mip_level = level;
        q.write_texture(
            dst,
            &a,
            TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(side as u32),
                rows_per_image: None,
            },
            Extent3d {
                width: side as u32,
                height: side as u32,
                depth_or_array_layers: 1,
            },
        );
        if side == 1 {
            break;
        }
        let half = side / 2;
        let mut next = vec![0; half * half];
        for (i, v) in next.iter_mut().enumerate() {
            let k = i / half * side * 2 + (i % half) * 2;
            *v = ((a[k] as u16 + a[k + 1] as u16 + a[k + side] as u16 + a[k + side + 1] as u16 + 2)
                / 4) as u8;
        }
        a = std::borrow::Cow::Owned(next);
        side = half;
    }
    let nv = noise.create_view(&Default::default());
    let lv = lut.create_view(&Default::default());
    let av = atlas.create_view(&Default::default());
    let sp = dev.create_sampler(&SamplerDescriptor {
        address_mode_u: AddressMode::Repeat,
        address_mode_v: AddressMode::Repeat,
        mag_filter: FilterMode::Linear,
        min_filter: FilterMode::Linear,
        mipmap_filter: MipmapFilterMode::Linear,
        ..Default::default()
    });
    let skyp = dev.create_render_pipeline(&RenderPipelineDescriptor {
        label: Some("Same measured-sun sky and cloud deck"),
        layout: None,
        vertex: VertexState {
            module: &module,
            entry_point: Some("sky_vs"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(FragmentState {
            module: &module,
            entry_point: Some("sky_fs"),
            targets: &[Some(ColorTargetState {
                format: config.format,
                blend: None,
                write_mask: ColorWrites::ALL,
            })],
            compilation_options: PipelineCompilationOptions {
                constants: &srgb_toggle,
                ..Default::default()
            },
        }),
        primitive: Default::default(),
        depth_stencil: Some(DepthStencilState {
            format: TextureFormat::Depth24Plus,
            depth_write_enabled: Some(false),
            depth_compare: Some(CompareFunction::Always),
            stencil: Default::default(),
            bias: Default::default(),
        }),
        multisample: Default::default(),
        multiview_mask: None,
        cache: None,
    });
    let all = [
        BindGroupEntry {
            binding: 0,
            resource: BindingResource::TextureView(&d.view),
        },
        BindGroupEntry {
            binding: 1,
            resource: BindingResource::TextureView(&classes.view),
        },
        BindGroupEntry {
            binding: 2,
            resource: BindingResource::TextureView(&bank.view),
        },
        BindGroupEntry {
            binding: 3,
            resource: uniform.as_entire_binding(),
        },
        BindGroupEntry {
            binding: 4,
            resource: BindingResource::TextureView(&lv),
        },
        BindGroupEntry {
            binding: 5,
            resource: BindingResource::TextureView(&av),
        },
        BindGroupEntry {
            binding: 6,
            resource: BindingResource::Sampler(&sp),
        },
    ];
    let mut ground_entries = all.to_vec();
    ground_entries.push(BindGroupEntry {
        binding: 8,
        resource: BindingResource::TextureView(&nv),
    });
    let group = dev.create_bind_group(&BindGroupDescriptor {
        label: None,
        layout: &pipe.get_bind_group_layout(0),
        entries: &ground_entries,
    });
    let skyg = dev.create_bind_group(&BindGroupDescriptor {
        label: None,
        layout: &skyp.get_bind_group_layout(0),
        entries: &all[3..],
    });
    let woodland = wood::Wood::new(
        &dev,
        &q,
        config.format,
        &uniform,
        &lv,
        &av,
        &sp,
        &module,
        crowns,
    )?;
    let lost = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let marker = lost.clone();
    dev.set_device_lost_callback(move |_, _| {
        marker.store(true, std::sync::atomic::Ordering::Release);
        if let Some(window) = web_sys::window() {
            let _ = window.post_message(&JsValue::from_str("tidal-native-device-state"), "/");
        }
    });
    Ok(GroundPass {
        lost,
        woodland,
        bird: None,
        module,
        format: config.format,
        config,
        sampler: sp,
        surface,
        dev,
        q,
        pipe,
        group,
        skyp,
        skyg,
        lut,
        uniform,
        depth,
        w,
        h,
    })
}
fn depth_view(dev:&Device,w:u32,h:u32)->TextureView {
    dev
        .create_texture(&TextureDescriptor {
            label: Some("Actual depth"),
            size: Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: TextureFormat::Depth24Plus,
            usage: TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        })
        .create_view(&Default::default())
}
impl GroundPass {
    fn add_map(&mut self, width: u32, height: u32, srgb: bool, src: bird::Source) -> Result<i32, JsValue> {
        self.bird
            .get_or_insert_with(|| {
                bird::Bird::new(
                    &self.dev,
                    self.format,
                    &self.module,
                    &self.uniform,
                    &self.sampler,
                )
            })
            .image(&self.dev, &self.q, width, height, srgb, src)
    }
}
#[wasm_bindgen]
impl GroundPass {
    pub fn close(&self) { self.dev.destroy(); }
    pub fn resize(&mut self,w:u32,h:u32)->Result<(),JsValue>{
        if (w,h)==(self.w,self.h) { return Ok(()); }
        if w==0 || h==0 || w>self.dev.limits().max_texture_dimension_2d || h>self.dev.limits().max_texture_dimension_2d {return Err(err("Invalid surface dimensions"));}
        self.config.width=w;self.config.height=h;
        self.surface.configure(&self.dev,&self.config);
        self.depth=depth_view(&self.dev,w,h);self.w=w;self.h=h;Ok(())
    }

    pub fn is_device_lost(&self) -> bool {
        self.lost.load(std::sync::atomic::Ordering::Acquire)
    }
    /// Lazy: terrain-only users never allocate the full glTF pipeline, texture chains or vertex buffers.
    pub fn reset_bird(&mut self) {
        self.bird = None;
    }
    pub fn bird_map(
        &mut self,
        width: u32,
        height: u32,
        srgb: bool,
        rgba: &[u8],
    ) -> Result<i32, JsValue> {
        self.add_map(width, height, srgb, bird::Source::Bytes(rgba))
    }
    pub fn bird_upload(&mut self, width: u32, height: u32, srgb: bool, write: &js_sys::Function) -> Result<i32, JsValue> {
        self.add_map(width, height, srgb, bird::Source::Writer(write))
    }
    pub fn bird_part(
        &mut self,
        vertex: &[u8],
        indices: &[u32],
        colour: i32,
        normal: i32,
        factors: &[f32],
    ) -> Result<u32, JsValue> {
        self.bird
            .as_mut()
            .ok_or_else(|| err("No bird textures"))?
            .part(&self.dev, vertex, indices, colour, normal, factors)
    }
    pub fn bird_lods(&mut self,bytes:&[u8],ranges:&[u32])->Result<(),JsValue>{
        self.bird.as_mut().ok_or_else(||err("No subject"))?.lod_indices(&self.dev,bytes,ranges)
    }
    pub fn companion_poses(&mut self,data:&[f32],near:u32,mid:u32)->Result<(),JsValue>{
        self.bird.as_mut().ok_or_else(||err("No subject"))?.companions(&self.dev,&self.q,data,near,mid)
    }
    pub fn bird_pose(&mut self, frame: &[f32]) -> Result<(), JsValue> {
        self.bird
            .as_mut()
            .ok_or_else(|| err("No bird geometry"))?
            .pose(&self.q, frame)
    }
    pub fn set_template(&mut self, vertices: &[f32], indices: &[u16]) -> Result<(), JsValue> {
        self.woodland.bark.template(&self.dev, vertices, indices)
    }
    pub fn set_physical(&mut self, sites: &[f32]) -> Result<u32, JsValue> {
        self.woodland.bark.sites(&self.dev, &self.q, sites)
    }
    pub fn set_wood(&mut self, rows: &[f32]) -> Result<u32, JsValue> {
        self.woodland.update(&self.dev, &self.q, rows)
    }
    /// Called only for a refreshed sky LUT. A zero valid flag keeps a stale JS caller compatible.
    pub fn set_sky_light(&self, values: &[f32]) -> Result<(), JsValue> {
        if values.len() != 8 || !values.iter().all(|x|x.is_finite()) { return Err(err("Bad diffuse sky and beam")); }
        let mut bytes = [0u8; 32];
        for (target, x) in bytes.chunks_exact_mut(4).zip(values) { target.copy_from_slice(&x.to_le_bytes()); }
        self.q.write_buffer(&self.uniform, 208, &bytes);
        Ok(())
    }
    pub fn present(
        &self,
        pose: &[f64],
        wx: &[f64],
        sky: &[u8],
        cull: bool,
    ) -> Result<u32, JsValue> {
        if self.is_device_lost() {
            return Err(err("WebGPU device lost"));
        }
        if wx.len() != 12 || (!sky.is_empty() && sky.len() != 48 * 32 * 4) {
            return Err(err("Bad weather or sky coefficients"));
        }
        if !sky.is_empty() {
            self.q.write_texture(
                self.lut.as_image_copy(),
                sky,
                TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(48 * 4),
                    rows_per_image: None,
                },
                self.lut.size(),
            )
        }
        if pose.len() != 25 || pose.iter().any(|n| !n.is_finite()) {
            return Err(err(
                "Expected finite camera/solar values and 4x4 Three clip matrix",
            ));
        }
        let [lon, lat, height, yaw, pitch, vfov, metric_lat, sun_up, sun_az] =
            <[f64; 9]>::try_from(&pose[..9]).unwrap();
        let xper = 111195. * metric_lat.to_radians().cos();
        let yper = 111195.;
        let [w, s, e, n] = DEM.bounds;
        let [cw, cs, ce, cn] = ESA.bounds;
        let hor = (1. - sun_up * sun_up).max(0.).sqrt();
        let a = [
            (lon - w) * xper,
            height,
            (lat - s) * yper,
            yaw.sin(),
            (e - w) * xper,
            (n - s) * yper,
            yaw.cos(),
            0.,
            pitch.sin(),
            pitch.cos(),
            1. / (vfov * 0.5_f64).tan(),
            self.w as f64 / self.h as f64,
            (w - cw) / (ce - cw),
            (cn - s) / (cn - cs),
            (e - w) / (ce - cw),
            -(n - s) / (cn - cs),
            sun_az.sin() * hor,
            sun_up,
            sun_az.cos() * hor,
            0.,
        ];
        let area = if cull {
            visible::rect(&a, &pose[9..], DEM.width, DEM.height)
        } else {
            Some([0, 0, DEM.width - 1, DEM.height - 1])
        };
        let [left, bottom, right, top] = area.unwrap_or([0; 4]);
        let bounds = [
            left as f64,
            bottom as f64,
            if self.woodland.bark.count > 0 { 1. } else { 0. },
            0.,
        ];
        let data: Vec<u8> = a
            .iter()
            .chain(pose[9..].iter())
            .chain(wx.iter())
            .chain(bounds.iter())
            .flat_map(|v| (*v as f32).to_ne_bytes())
            .collect();
        self.q.write_buffer(&self.uniform, 0, &data);
        let frame = match self.surface.get_current_texture() {
            CurrentSurfaceTexture::Success(f) | CurrentSurfaceTexture::Suboptimal(f) => f,
            _ => return Err(err("WebGPU surface not drawable")),
        };
        let target = frame.texture.create_view(&Default::default());
        let mut enc = self.dev.create_command_encoder(&Default::default());
        {
            let mut p = enc.begin_render_pass(&RenderPassDescriptor {
                label: Some("Visible terrain on actual canvas"),
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: &target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: Operations {
                        load: LoadOp::Clear(Color {
                            r: 0.71,
                            g: 0.77,
                            b: 0.81,
                            a: 1.,
                        }),
                        store: StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                    view: &self.depth,
                    depth_ops: Some(Operations {
                        load: LoadOp::Clear(1.),
                        store: StoreOp::Discard,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            if !cull || !visible::hides_sky(&a, &pose[9..], DEM.width, DEM.height) {
                p.set_pipeline(&self.skyp);
                p.set_bind_group(0, &self.skyg, &[]);
                p.draw(0..3, 0..1);
            }
            p.set_pipeline(&self.pipe);
            p.set_bind_group(0, &self.group, &[]);
            if area.is_some() {
                p.draw(0..(right - left + 1) * 2, 0..top - bottom);
            }
            self.woodland.draw(&mut p);
            if let Some(bird) = &self.bird {
                bird.draw(&mut p);
            }
        }
        self.q.submit([enc.finish()]);
        self.q.present(frame);
        Ok((right - left) * (top - bottom) * 2)
    }
}
