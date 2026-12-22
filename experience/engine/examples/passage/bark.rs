use super::err;
use wasm_bindgen::JsValue;
use wgpu::{util::DeviceExt, *};
pub struct Bark {
    pipe: RenderPipeline,
    bind: BindGroup,
    template: Option<(Buffer, Buffer, u32)>,
    site: Buffer,
    capacity: u64,
    pub count: u32,
}
impl Bark {
    pub fn new(
        d: &Device,
        format: TextureFormat,
        m: &ShaderModule,
        frame: &Buffer,
        material: &TextureView,
        sampler: &Sampler,
        atlas: &TextureView,
    ) -> Self {
        let vertex = vertex_attr_array![0=>Float32x3,1=>Float32x3,2=>Float32x3,3=>Float32x2,4=>Float32x2,5=>Float32x2,6=>Float32x4];
        let site = vertex_attr_array![7=>Float32x4,8=>Float32x4,9=>Float32x4,10=>Float32x4];
        let flag = [(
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
            label: Some("Production boughs, trunk and root instances"),
            layout: None,
            vertex: VertexState {
                module: m,
                entry_point: Some("bough_vs"),
                buffers: &[
                    Some(VertexBufferLayout {
                        array_stride: 80,
                        step_mode: VertexStepMode::Vertex,
                        attributes: &vertex,
                    }),
                    Some(VertexBufferLayout {
                        array_stride: 64,
                        step_mode: VertexStepMode::Instance,
                        attributes: &site,
                    }),
                ],
                compilation_options: Default::default(),
            },
            fragment: Some(FragmentState {
                module: m,
                entry_point: Some("bough_fs"),
                targets: &[Some(ColorTargetState {
                    format,
                    blend: None,
                    write_mask: ColorWrites::ALL,
                })],
                compilation_options: PipelineCompilationOptions {
                    constants: &flag,
                    ..Default::default()
                },
            }),
            primitive: Default::default(),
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
        let bind = d.create_bind_group(&BindGroupDescriptor {
            label: Some("Tree geometry uses existing sun, atlas and device"),
            layout: &pipe.get_bind_group_layout(0),
            entries: &[
                BindGroupEntry {
                    binding: 3,
                    resource: frame.as_entire_binding(),
                },
                BindGroupEntry {
                    binding: 5,
                    resource: BindingResource::TextureView(material),
                },
                BindGroupEntry {
                    binding: 6,
                    resource: BindingResource::Sampler(sampler),
                },
                BindGroupEntry {
                    binding: 7,
                    resource: BindingResource::TextureView(atlas),
                },
            ],
        });
        let site = d.create_buffer(&BufferDescriptor {
            label: Some("Local physical tree sites"),
            size: 64,
            usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        Self {
            pipe,
            bind,
            template: None,
            site,
            capacity: 64,
            count: 0,
        }
    }
    pub fn template(&mut self, d: &Device, v: &[f32], ix: &[u16]) -> Result<(), JsValue> {
        if v.is_empty()
            || v.len() % 20 != 0
            || v.len() > 20 * 65536
            || !v.iter().all(|n| n.is_finite())
            || ix.is_empty()
            || ix.len() % 3 != 0
            || ix.iter().any(|i| *i as usize >= v.len() / 20)
        {
            return Err(err("Invalid shared tree template"));
        }
        let buf = |name, bytes: &[u8], usage| {
            d.create_buffer_init(&util::BufferInitDescriptor {
                label: Some(name),
                contents: bytes,
                usage,
            })
        };
        self.template = Some((
            buf(
                "Woody vertices",
                bytemuck::cast_slice(v),
                BufferUsages::VERTEX,
            ),
            buf(
                "Woody indices",
                bytemuck::cast_slice(ix),
                BufferUsages::INDEX,
            ),
            ix.len() as u32,
        ));
        Ok(())
    }
    pub fn sites(&mut self, d: &Device, q: &Queue, s: &[f32]) -> Result<u32, JsValue> {
        if s.len() % 16 != 0 || s.len() > 16 * 2048 || !s.iter().all(|x| x.is_finite()) {
            return Err(err("Invalid close tree stand"));
        }
        let b = bytemuck::cast_slice(s);
        if b.len() as u64 > self.capacity {
            self.capacity = (b.len() as u64).next_power_of_two();
            self.site = d.create_buffer(&BufferDescriptor {
                label: Some("Visible physical stems"),
                size: self.capacity,
                usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
        }
        self.count = (s.len() / 16) as u32;
        if !b.is_empty() {
            q.write_buffer(&self.site, 0, b)
        }
        Ok(self.count)
    }
    pub fn draw<'a>(&'a self, p: &mut RenderPass<'a>) {
        if self.count == 0 {
            return;
        }
        if let Some((v, i, n)) = &self.template {
            p.set_pipeline(&self.pipe);
            p.set_bind_group(0, &self.bind, &[]);
            p.set_vertex_buffer(0, v.slice(..));
            p.set_vertex_buffer(1, self.site.slice(..));
            p.set_index_buffer(i.slice(..), IndexFormat::Uint16);
            p.draw_indexed(0..*n, 0, 0..self.count)
        }
    }
}
