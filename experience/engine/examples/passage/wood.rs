use super::err;
use wasm_bindgen::JsValue;
use wgpu::*;
pub struct Wood {
    pipeline: RenderPipeline,
    group: BindGroup,
    instances: Buffer,
    count: u32,
    pub bark: super::bark::Bark,
    capacity: u64,
}
impl Wood {
    pub fn new(
        d: &Device,
        q: &Queue,
        format: TextureFormat,
        frame: &Buffer,
        sky: &TextureView,
        material: &TextureView,
        sampler: &Sampler,
        m: &ShaderModule,
        pixels: &[u8],
    ) -> Result<Self, JsValue> {
        let (mut w, mut h) = (768u32, 834u32);
        if pixels.len() != w as usize * h as usize * 4 {
            return Err(err("Invalid woodland atlas"));
        }
        let tex = d.create_texture(&TextureDescriptor {
            label: Some("Shared optical canopy atlas"),
            size: Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 10,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: TextureFormat::Rgba8Unorm,
            usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let mut p = std::borrow::Cow::Borrowed(pixels);
        for l in 0..10 {
            let mut dest = tex.as_image_copy();
            dest.mip_level = l;
            q.write_texture(
                dest,
                &p,
                TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(w * 4),
                    rows_per_image: None,
                },
                Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
            );
            if l == 9 {
                break;
            }
            let (a, b) = ((w / 2).max(1), (h / 2).max(1));
            let mut next = vec![0; (a * b * 4) as usize];
            for j in 0..b {
                for i in 0..a {
                    for k in 0..4 {
                        let at = |x: u32, y: u32| {
                            p[((y.min(h - 1) * w + x.min(w - 1)) * 4 + k) as usize] as u32
                        };
                        next[((j * a + i) * 4 + k) as usize] = ((at(2 * i, 2 * j)
                            + at(2 * i + 1, 2 * j)
                            + at(2 * i, 2 * j + 1)
                            + at(2 * i + 1, 2 * j + 1)
                            + 2)
                            / 4)
                            as u8
                    }
                }
            }
            p = std::borrow::Cow::Owned(next);
            w = a;
            h = b;
        }
        let view = tex.create_view(&Default::default());
        let attrs = vertex_attr_array![0=>Float32x4,1=>Float32x4,2=>Float32x4];
        let srgb = [(
            "SRGB_ATTACHMENT",
            if matches!(
                format,
                TextureFormat::Bgra8UnormSrgb | TextureFormat::Rgba8UnormSrgb
            ) {
                1.
            } else {
                0.
            },
        )];
        let pipe = d.create_render_pipeline(&RenderPipelineDescriptor {
            label: Some("Survey + original illustrative stem instances"),
            layout: None,
            vertex: VertexState {
                module: m,
                entry_point: Some("crown_vs"),
                buffers: &[Some(VertexBufferLayout {
                    array_stride: 48,
                    step_mode: VertexStepMode::Instance,
                    attributes: &attrs,
                })],
                compilation_options: Default::default(),
            },
            fragment: Some(FragmentState {
                module: m,
                entry_point: Some("crown_fs"),
                targets: &[Some(ColorTargetState {
                    format,
                    blend: None,
                    write_mask: ColorWrites::ALL,
                })],
                compilation_options: PipelineCompilationOptions {
                    constants: &srgb,
                    ..Default::default()
                },
            }),
            primitive: PrimitiveState::default(),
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
        let group = d.create_bind_group(&BindGroupDescriptor {
            label: Some("Single world canopy, shared camera and sky"),
            layout: &pipe.get_bind_group_layout(0),
            entries: &[
                BindGroupEntry {
                    binding: 3,
                    resource: frame.as_entire_binding(),
                },
                BindGroupEntry {
                    binding: 4,
                    resource: BindingResource::TextureView(sky),
                },
                BindGroupEntry {
                    binding: 6,
                    resource: BindingResource::Sampler(sampler),
                },
                BindGroupEntry {
                    binding: 7,
                    resource: BindingResource::TextureView(&view),
                },
            ],
        });
        let instances = d.create_buffer(&BufferDescriptor {
            label: Some("Canopy sites"),
            size: 48,
            usage: BufferUsages::COPY_DST | BufferUsages::VERTEX,
            mapped_at_creation: false,
        });
        let bark = super::bark::Bark::new(d, format, m, frame, material, sampler, &view);
        Ok(Self {
            bark,
            pipeline: pipe,
            group,
            instances,
            capacity: 48,
            count: 0,
        })
    }
    pub fn update(&mut self, d: &Device, q: &Queue, raw: &[f32]) -> Result<u32, JsValue> {
        if raw.len() % 12 != 0 || raw.len() > 12 * 300000 || !raw.iter().all(|x| x.is_finite()) {
            return Err(err("Invalid canopy instance table"));
        }
        let bytes = bytemuck::cast_slice(raw);
        if bytes.len() as u64 > self.capacity {
            self.capacity = (bytes.len() as u64).next_power_of_two();
            self.instances = d.create_buffer(&BufferDescriptor {
                label: Some("Culled geographic trees"),
                size: self.capacity,
                usage: BufferUsages::COPY_DST | BufferUsages::VERTEX,
                mapped_at_creation: false,
            });
        }
        self.count = raw.len() as u32 / 12;
        if self.count > 0 {
            q.write_buffer(&self.instances, 0, bytes);
        }
        Ok(self.count)
    }
    pub fn draw<'a>(&'a self, p: &mut RenderPass<'a>) {
        if self.count > 0 {
            p.set_pipeline(&self.pipeline);
            p.set_bind_group(0, &self.group, &[]);
            p.set_vertex_buffer(0, self.instances.slice(..));
            p.draw(0..6, 0..self.count)
        }
        self.bark.draw(p);
    }
}
