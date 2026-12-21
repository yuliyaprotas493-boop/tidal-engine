use glam::{Mat4, Vec3};
use wasm_bindgen::prelude::*;
use web_sys::HtmlCanvasElement;
use wgpu::{util::DeviceExt, *};

#[wasm_bindgen]
pub struct Atlas {
    device: Device,
    queue: Queue,
    surface: Surface<'static>,
    config: SurfaceConfiguration,
    pipeline: RenderPipeline,
    group: BindGroup,
    uniform: Buffer,
    depth: TextureView,
    indices: Buffer,
    count: u32,
    side: u32,
    indirect: bool,
    dem: TextureView,
    land: TextureView,
}

#[wasm_bindgen]
pub async fn open_atlas(
    canvas: HtmlCanvasElement,
    low: bool,
    horizon_bytes: &[u8],
    light_bytes: &[u8],
    bounce_bytes: &[u8],
) -> Result<Atlas, JsValue> {
    if horizon_bytes.len() != 320 * 320 * 4 {
        return Err("远景高程图长度异常".into());
    }
    if light_bytes.len() != 640 * 320 * 4 {
        return Err("地形遮光图长度异常".into());
    }
    if bounce_bytes.len() != 640 * 640 * 4 {
        return Err("漫反射反弹光图长度异常".into());
    }
    console_error_panic_hook::set_once();
    let mut instance_desc = wgpu::InstanceDescriptor::new_without_display_handle();
    instance_desc.backends = wgpu::Backends::BROWSER_WEBGPU;
    let instance = wgpu::Instance::new(instance_desc);
    let surface = instance
        .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
        .map_err(|e| JsValue::from_str(&format!("create surface: {e}")))?;
    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::LowPower,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
            apply_limit_buckets: true,
        })
        .await
        .map_err(|e| JsValue::from_str(&format!("request adapter: {e}")))?;

    let capabilities = surface.get_capabilities(&adapter);
    let format = capabilities
        .formats
        .first()
        .copied()
        .ok_or_else(|| JsValue::from_str("surface has no compatible color format"))?;
    let (device, queue) = adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("tidal-engine-web-device"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::downlevel_webgl2_defaults()
                .using_resolution(adapter.limits()),
            memory_hints: wgpu::MemoryHints::MemoryUsage,
            ..Default::default()
        })
        .await
        .map_err(|e| JsValue::from_str(&format!("request device: {e}")))?;
    let width = canvas.width().max(1);
    let height = canvas.height().max(1);
    let config = wgpu::SurfaceConfiguration {
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        format,
        color_space: wgpu::SurfaceColorSpace::Auto,
        width,
        height,
        present_mode: capabilities
            .present_modes
            .iter()
            .copied()
            .find(|m| *m == wgpu::PresentMode::Fifo)
            .or_else(|| capabilities.present_modes.first().copied())
            .ok_or_else(|| JsValue::from_str("surface has no present mode"))?,
        desired_maximum_frame_latency: 2,
        alpha_mode: capabilities
            .alpha_modes
            .first()
            .copied()
            .unwrap_or(wgpu::CompositeAlphaMode::Auto),
        view_formats: vec![],
    };
    surface.configure(&device, &config);
    let depth = device
        .create_texture(&texture(
            width,
            height,
            TextureFormat::Depth32Float,
            TextureUsages::RENDER_ATTACHMENT,
        ))
        .create_view(&Default::default());
    let layer = |n, format| {
        device
            .create_texture(&texture(
                n,
                n,
                format,
                TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
            ))
            .create_view(&Default::default())
    };
    let dem = layer(640, TextureFormat::R16Uint);
    let land = layer(2560, TextureFormat::R8Uint);
    // 可重复的三维随机场，仅启动时构造一次，硬件三线性插值。
    let mut seed = 0x728f131bu32;
    let field: Vec<u8> = (0..64 * 64 * 64)
        .map(|_| {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            (seed >> 24) as u8
        })
        .collect();
    let mut desc = texture(
        64,
        64,
        TextureFormat::R8Unorm,
        TextureUsages::TEXTURE_BINDING,
    );
    desc.dimension = TextureDimension::D3;
    desc.size.depth_or_array_layers = 64;
    let volume = device
        .create_texture_with_data(&queue, &desc, Default::default(), &field)
        .create_view(&Default::default());
    let horizon = device
        .create_texture_with_data(
            &queue,
            &texture(
                320,
                320,
                TextureFormat::Rgba8Unorm,
                TextureUsages::TEXTURE_BINDING,
            ),
            Default::default(),
            horizon_bytes,
        )
        .create_view(&Default::default());
    let lighting = device
        .create_texture_with_data(
            &queue,
            &texture(
                640,
                320,
                TextureFormat::Rgba8Unorm,
                TextureUsages::TEXTURE_BINDING,
            ),
            Default::default(),
            light_bytes,
        )
        .create_view(&Default::default());
    let bounce = device
        .create_texture_with_data(
            &queue,
            &texture(
                640,
                640,
                TextureFormat::Rgba8Unorm,
                TextureUsages::TEXTURE_BINDING,
            ),
            Default::default(),
            bounce_bytes,
        )
        .create_view(&Default::default());
    let sample = device.create_sampler(&SamplerDescriptor {
        address_mode_u: AddressMode::Repeat,
        address_mode_v: AddressMode::Repeat,
        address_mode_w: AddressMode::Repeat,
        mag_filter: FilterMode::Linear,
        min_filter: FilterMode::Linear,
        ..Default::default()
    });
    let uniform = device.create_buffer(&BufferDescriptor {
        label: None,
        size: 176,
        usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let shader = device.create_shader_module(ShaderModuleDescriptor {
        label: Some("区域地形"),
        source: ShaderSource::Wgsl(include_str!("land.wgsl").into()),
    });
    let pipeline = device.create_render_pipeline(&RenderPipelineDescriptor {
        label: None,
        layout: None,
        vertex: VertexState {
            module: &shader,
            entry_point: Some("vs"),
            compilation_options: Default::default(),
            buffers: &[],
        },
        primitive: Default::default(),
        depth_stencil: Some(DepthStencilState {
            format: TextureFormat::Depth32Float,
            depth_write_enabled: Some(true),
            depth_compare: Some(CompareFunction::LessEqual),
            stencil: Default::default(),
            bias: Default::default(),
        }),
        multisample: Default::default(),
        fragment: Some(FragmentState {
            module: &shader,
            entry_point: Some("fs"),
            compilation_options: Default::default(),
            targets: &[Some(ColorTargetState {
                format,
                blend: None,
                write_mask: ColorWrites::ALL,
            })],
        }),
        multiview_mask: None,
        cache: None,
    });
    let group = device.create_bind_group(&BindGroupDescriptor {
        label: None,
        layout: &pipeline.get_bind_group_layout(0),
        entries: &[
            BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            },
            BindGroupEntry {
                binding: 1,
                resource: BindingResource::TextureView(&dem),
            },
            BindGroupEntry {
                binding: 2,
                resource: BindingResource::TextureView(&land),
            },
            BindGroupEntry {
                binding: 3,
                resource: BindingResource::TextureView(&volume),
            },
            BindGroupEntry {
                binding: 7,
                resource: BindingResource::TextureView(&bounce),
            },
            BindGroupEntry {
                binding: 6,
                resource: BindingResource::TextureView(&lighting),
            },
            BindGroupEntry {
                binding: 5,
                resource: BindingResource::TextureView(&horizon),
            },
            BindGroupEntry {
                binding: 4,
                resource: BindingResource::Sampler(&sample),
            },
        ],
    });
    let (indices, count, side) = mesh(&device, low);
    Ok(Atlas {
        device,
        queue,
        surface,
        config,
        pipeline,
        group,
        uniform,
        depth,
        indices,
        count,
        side,
        dem,
        land,
        indirect: true,
    })
}

fn texture(
    width: u32,
    height: u32,
    format: TextureFormat,
    usage: TextureUsages,
) -> TextureDescriptor<'static> {
    TextureDescriptor {
        texture_binding_view_dimension: None,
        label: None,
        size: Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: TextureDimension::D2,
        format,
        usage,
        view_formats: &[],
    }
}

#[wasm_bindgen]
impl Atlas {
    // 两层纹理共用固定的 4×4 环形槽。按全局块号取余，不搬移重叠区。
    pub fn install(&self, x: u32, z: u32, data: &[u8]) -> Result<(), JsValue> {
        if x >= 8 || z >= 8 || data.len() != 460800 {
            return Err("瓦片格式异常".into());
        }
        let (height, land) = data.split_at(51200);
        for (view, n, stride, src) in [(&self.dem, 160, 320, height), (&self.land, 640, 640, land)]
        {
            self.queue.write_texture(
                TexelCopyTextureInfo {
                    texture: view.texture(),
                    mip_level: 0,
                    origin: Origin3d {
                        x: (x % 4) * n,
                        y: (z % 4) * n,
                        z: 0,
                    },
                    aspect: TextureAspect::All,
                },
                src,
                TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(stride),
                    rows_per_image: None,
                },
                Extent3d {
                    width: n,
                    height: n,
                    depth_or_array_layers: 1,
                },
            );
        }
        Ok(())
    }
    pub fn quality(&mut self, low: bool) {
        if low != (self.side < 200) {
            (self.indices, self.count, self.side) = mesh(&self.device, low);
        }
    }
    pub fn resize(&mut self, width: u32, height: u32) {
        if width == 0 || height == 0 {
            return;
        }
        self.config.width = width;
        self.config.height = height;
        self.surface.configure(&self.device, &self.config);
        self.depth = self
            .device
            .create_texture(&texture(
                width,
                height,
                TextureFormat::Depth32Float,
                TextureUsages::RENDER_ATTACHMENT,
            ))
            .create_view(&Default::default());
    }

    pub fn bounce(&mut self, enabled: bool) {
        self.indirect = enabled;
    }
    pub fn draw(
        &self,
        x: f32,
        z: f32,
        h: f32,
        yaw: f32,
        pitch: f32,
        time: f32,
        sun: f32,
        ox: i32,
        oz: i32,
    ) -> Result<bool, JsValue> {
        let frame = match self.surface.get_current_texture() {
            CurrentSurfaceTexture::Success(f) | CurrentSurfaceTexture::Suboptimal(f) => f,
            CurrentSurfaceTexture::Lost | CurrentSurfaceTexture::Outdated => {
                self.surface.configure(&self.device, &self.config);
                return Ok(false);
            }
            CurrentSurfaceTexture::Validation => return Err("绘制验证失败".into()),
            _ => return Ok(false),
        };
        let eye = Vec3::new(x, h, z);
        let ray = Vec3::new(
            yaw.sin() * pitch.cos(),
            pitch.sin(),
            -yaw.cos() * pitch.cos(),
        );
        let view = Mat4::look_to_rh(Vec3::ZERO, ray, Vec3::Y);
        let vp = Mat4::perspective_rh(
            0.91 + 0.16 * ((950. - eye.y) / 650.).clamp(0., 1.),
            self.config.width as f32 / self.config.height as f32,
            5.,
            65000.,
        ) * view;
        let mut data = [0f32; 44];
        data[..16].copy_from_slice(&vp.to_cols_array());
        data[16..32].copy_from_slice(&vp.inverse().to_cols_array());
        data[32..35].copy_from_slice(&eye.to_array());
        data[35..40].copy_from_slice(&[
            time,
            self.side as f32,
            if self.indirect { 1. } else { 0. },
            71.29892,
            0.,
        ]);
        data[40] = ox as f32 * 160.;
        data[41] = oz as f32 * 160.;
        // 真实 NOAA/Spencer 太阳星历：北卡累利阿 62.19979°N, 30.32295°E，春季迁徙窗口（5月1日 DOY=121），Z 轴朝南。
        let sdir = solar_direction_local(62.19979, 121.0, sun as f64);
        data[39] = sdir[0];
        data[42] = sdir[1];
        data[43] = sdir[2];
        self.queue
            .write_buffer(&self.uniform, 0, bytemuck::cast_slice(&data));
        let target = frame.texture.create_view(&Default::default());
        let mut enc = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_render_pass(&RenderPassDescriptor {
                label: None,
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: &target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: Operations {
                        load: LoadOp::Clear(Color::BLACK),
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
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &self.group, &[]);
            pass.set_index_buffer(self.indices.slice(..), IndexFormat::Uint32);
            pass.draw_indexed(0..self.count, 0, 0..1);
            // 林地近景单次实例绘制，镜头升高后完全跳过。
            if h < 2100.0 {
                let n = if self.side < 200 { 128 } else { 256 };
                pass.draw(0..6, 1..1 + n * n);
                if h < 900.0 {
                    let m = if self.side < 200 { 40 } else { 80 };
                    let start = 1 + n * n;
                    pass.draw(0..45, start..start + m * m);
                }
            }
        }
        self.queue.submit(Some(enc.finish()));
        self.queue.present(frame);
        Ok(true)
    }
}

fn mesh(device: &Device, low: bool) -> (Buffer, u32, u32) {
    // 前三个索引画天空。切换画质时只重建索引，顶点由显卡按相机位置生成。
    let side: u32 = if low { 144 } else { 256 };
    let mut grid = Vec::with_capacity((side * side * 6 + 3) as usize);
    grid.extend([0, 1, 2]);
    for y in 0..side {
        for x in 0..side {
            let a = 3 + y * (side + 1) + x;
            let b = a + side + 1;
            grid.extend([a, b, a + 1, a + 1, b, b + 1]);
        }
    }
    let count = grid.len() as u32;
    let indices = device.create_buffer_init(&util::BufferInitDescriptor {
        label: None,
        contents: bytemuck::cast_slice(&grid),
        usage: BufferUsages::INDEX,
    });
    (indices, count, side)
}

/// NOAA/Spencer 太阳方向计算：返回局部坐标系 [东(+X), 上(+Y), 南(+Z)] 单位向量。
fn solar_direction_local(lat_deg: f64, day_of_year: f64, local_solar_hour: f64) -> [f32; 3] {
    let gamma = 2.0 * std::f64::consts::PI / 365.0
        * (day_of_year - 1.0 + (local_solar_hour - 12.0) / 24.0);
    let decl = 0.006918
        - 0.399912 * gamma.cos()
        + 0.070257 * gamma.sin()
        - 0.006758 * (2.0 * gamma).cos()
        + 0.000907 * (2.0 * gamma).sin()
        - 0.002697 * (3.0 * gamma).cos()
        + 0.001480 * (3.0 * gamma).sin();
    let ha = (local_solar_hour - 12.0) * std::f64::consts::PI / 12.0;
    let (sl, cl) = lat_deg.to_radians().sin_cos();
    let (sd, cd) = decl.sin_cos();
    let (sh, ch) = ha.sin_cos();
    let east = -cd * sh;
    let up = sl * sd + cl * cd * ch;
    let south = sl * cd * ch - cl * sd;
    let len = (east * east + up * up + south * south).sqrt().max(1e-9);
    [(east / len) as f32, (up / len) as f32, (south / len) as f32]
}
