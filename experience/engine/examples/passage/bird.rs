use super::err;
use wasm_bindgen::JsValue;
use wgpu::{util::DeviceExt, *};
struct Part {
    v: Buffer,
    ix: Buffer,
    bind: BindGroup,
    n: u32,
}
struct Batch {
    u: Buffer,
    b: BindGroup,
    lod: usize,
    count: u32,
}
/// Existing decoded glTF bitmap, or the legacy typed-array fallback. Neither owns the artist asset.
pub enum Source<'a> { Bytes(&'a [u8]), Writer(&'a js_sys::Function) }
pub struct Bird {
    pipeline: RenderPipeline,
    frame: BindGroup,
    skin: BindGroup,
    uniform: Buffer,
    sampler: Sampler,
    views: Vec<TextureView>,
    parts: Vec<Part>,
    mips: [Option<RenderPipeline>; 2],
    indices: Option<Buffer>,
    ranges: Vec<[std::ops::Range<u32>; 2]>,
    batches: Vec<Batch>,
    visible: bool,
}
impl Bird {
    pub fn new(
        d: &Device,
        format: TextureFormat,
        module: &ShaderModule,
        scene: &Buffer,
        sampler: &Sampler,
    ) -> Self {
        let attrs = vertex_attr_array![0=>Float32x3,1=>Float32x3,2=>Float32x2,3=>Float32x4,4=>Uint16x4,5=>Float32x4];
        let gamma = [(
            "SRGB_ATTACHMENT",
            if matches!(
                format,
                TextureFormat::Bgra8UnormSrgb | TextureFormat::Rgba8UnormSrgb
            ) {
                1.0
            } else {
                0.0
            },
        )];
        let pipeline = d.create_render_pipeline(&RenderPipelineDescriptor {
            label: Some("One original skinned subject, same game device"),
            layout: None,
            vertex: VertexState {
                module,
                entry_point: Some("bird_vs"),
                buffers: &[Some(VertexBufferLayout {
                    array_stride: 72,
                    step_mode: VertexStepMode::Vertex,
                    attributes: &attrs,
                })],
                compilation_options: Default::default(),
            },
            fragment: Some(FragmentState {
                module,
                entry_point: Some("bird_fs"),
                targets: &[Some(ColorTargetState {
                    format,
                    blend: None,
                    write_mask: ColorWrites::ALL,
                })],
                compilation_options: PipelineCompilationOptions {
                    constants: &gamma,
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
        let uniform = d.create_buffer(&BufferDescriptor {
            label: Some("One 62 joint palette and 3 bind matrices"),
            size: 3 * 65 * 64,
            usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let frame = d.create_bind_group(&BindGroupDescriptor {
            label: Some("Existing shared camera/lighting"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[BindGroupEntry {
                binding: 3,
                resource: scene.as_entire_binding(),
            }],
        });
        let skin = d.create_bind_group(&BindGroupDescriptor {
            label: Some("Public authored pose"),
            layout: &pipeline.get_bind_group_layout(1),
            entries: &[BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        Self {
            pipeline,
            frame,
            skin,
            uniform,
            sampler: sampler.clone(),
            views: vec![],
            parts: vec![],
            mips: [None, None],
            indices: None,
            ranges: vec![],
            batches: vec![],
            visible: false,
        }
    }
    pub fn image(
        &mut self,
        d: &Device,
        q: &Queue,
        w: u32,
        h: u32,
        srgb: bool,
        src: Source,
    ) -> Result<i32, JsValue> {
        if w == 0
            || h == 0
            || w > 4096
            || h > 4096
            || matches!(&src, Source::Bytes(data) if data.len() != w as usize * h as usize * 4)
            || self.views.len() > 15
        {
            return Err(err("Invalid bird texture"));
        }
        let format = if srgb {
            TextureFormat::Rgba8UnormSrgb
        } else {
            TextureFormat::Rgba8Unorm
        };
        let levels = w.max(h).ilog2() + 1;
        let tex = d.create_texture(&TextureDescriptor {
            label: Some("Original plumage texture"),
            size: Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: levels,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format,
            usage: TextureUsages::TEXTURE_BINDING
                | TextureUsages::COPY_DST
                | TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        match src {
            Source::Bytes(data) => q.write_texture(tex.as_image_copy(), data,
                TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(w * 4), rows_per_image: None }, tex.size()),
            // The browser writes the existing ImageData on this very queue. No duplicate
            // WASM allocation, second device or external-image blit.
            Source::Writer(write) => {
                let queue = q.as_webgpu().ok_or_else(|| err("No browser GPU queue"))?;
                let target = tex.as_webgpu().ok_or_else(|| err("No browser GPU texture"))?;
                if let Err(e) = write.call2(&JsValue::UNDEFINED, queue.as_ref(), target.as_ref()) {
                    tex.destroy();
                    return Err(e);
                }
            }
        }
        if levels > 1 {
            let pipe = self.mips[usize::from(srgb)].get_or_insert_with(|| {
                let module = d.create_shader_module(ShaderModuleDescriptor {
                    label: Some("Public glTF mip filter"),
                    source: ShaderSource::Wgsl(include_str!("glb_mips.wgsl").into()),
                });
                d.create_render_pipeline(&RenderPipelineDescriptor {
                    label: Some("glTF one-time image mip generation"),
                    layout: None,
                    vertex: VertexState {
                        module: &module,
                        entry_point: Some("vs"),
                        buffers: &[],
                        compilation_options: Default::default(),
                    },
                    fragment: Some(FragmentState {
                        module: &module,
                        entry_point: Some("fs"),
                        targets: &[Some(ColorTargetState {
                            format,
                            blend: None,
                            write_mask: ColorWrites::ALL,
                        })],
                        compilation_options: Default::default(),
                    }),
                    primitive: Default::default(),
                    depth_stencil: None,
                    multisample: Default::default(),
                    multiview_mask: None,
                    cache: None,
                })
            });
            let view = |level| {
                tex.create_view(&TextureViewDescriptor {
                    base_mip_level: level,
                    mip_level_count: Some(1),
                    ..Default::default()
                })
            };
            let layout = pipe.get_bind_group_layout(0);
            let mut enc = d.create_command_encoder(&CommandEncoderDescriptor {
                label: Some("glTF one-time mip chain"),
            });
            for level in 1..levels {
                let parent = view(level - 1);
                let dst = view(level);
                let bind = d.create_bind_group(&BindGroupDescriptor {
                    label: None,
                    layout: &layout,
                    entries: &[
                        BindGroupEntry {
                            binding: 0,
                            resource: BindingResource::TextureView(&parent),
                        },
                        BindGroupEntry {
                            binding: 1,
                            resource: BindingResource::Sampler(&self.sampler),
                        },
                    ],
                });
                let mut pass = enc.begin_render_pass(&RenderPassDescriptor {
                    label: None,
                    color_attachments: &[Some(RenderPassColorAttachment {
                        view: &dst,
                        resolve_target: None,
                        depth_slice: None,
                        ops: Operations {
                            load: LoadOp::Clear(Color::TRANSPARENT),
                            store: StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                pass.set_pipeline(pipe);
                pass.set_bind_group(0, &bind, &[]);
                pass.draw(0..3, 0..1);
            }
            q.submit([enc.finish()]);
        }
        self.views.push(tex.create_view(&Default::default()));
        Ok(self.views.len() as i32 - 1)
    }
    pub fn part(
        &mut self,
        d: &Device,
        raw: &[u8],
        ix: &[u32],
        c: i32,
        n: i32,
        f: &[f32],
    ) -> Result<u32, JsValue> {
        if raw.is_empty()
            || raw.len() % 72 != 0
            || raw.len() > 16_000_000
            || ix.is_empty()
            || ix.len() % 3 != 0
            || ix.iter().any(|v| *v as usize >= raw.len() / 72)
            || self.parts.len() >= 48
            || f.len() != 8
            || !f.iter().all(|x| x.is_finite())
        {
            return Err(err("Invalid glTF geometry/material"));
        }
        let tex = self
            .views
            .get(c as usize)
            .ok_or_else(|| err("Missing glTF color map"))?;
        let norm = self
            .views
            .get(n as usize)
            .ok_or_else(|| err("Missing glTF normal map"))?;
        let put = |label, usage, contents| {
            d.create_buffer_init(&util::BufferInitDescriptor {
                label: Some(label),
                usage,
                contents,
            })
        };
        let uniform = put(
            "glTF material",
            BufferUsages::UNIFORM,
            bytemuck::cast_slice(f),
        );
        let bind = d.create_bind_group(&BindGroupDescriptor {
            label: Some("Shared public plumage maps"),
            layout: &self.pipeline.get_bind_group_layout(2),
            entries: &[
                BindGroupEntry {
                    binding: 0,
                    resource: BindingResource::TextureView(tex),
                },
                BindGroupEntry {
                    binding: 1,
                    resource: BindingResource::TextureView(norm),
                },
                BindGroupEntry {
                    binding: 2,
                    resource: BindingResource::Sampler(&self.sampler),
                },
                BindGroupEntry {
                    binding: 3,
                    resource: uniform.as_entire_binding(),
                },
            ],
        });
        self.parts.push(Part {
            v: put("glTF vertices", BufferUsages::VERTEX, raw),
            ix: put(
                "glTF indices",
                BufferUsages::INDEX,
                bytemuck::cast_slice(ix),
            ),
            bind,
            n: ix.len() as u32,
        });
        Ok(ix.len() as u32 / 3)
    }
    pub fn lod_indices(&mut self, d: &Device, bytes: &[u8], meta: &[u32]) -> Result<(), JsValue> {
        if bytes.len() != 44864 || meta.len() != 4 * self.parts.len() {
            return Err(err("Invalid companion index input"));
        }
        // JS validated the container. Independently bound each GPU source vertex and skip empty parts.
        let mut ranges = Vec::with_capacity(self.parts.len());
        for (part, r) in self.parts.iter().zip(meta.chunks_exact(4)) {
            let range = |start: u32, count: u32| -> Result<std::ops::Range<u32>, JsValue> {
                let end = start
                    .checked_add(count)
                    .ok_or_else(|| err("Companion index overflow"))?;
                if count % 3 != 0 || end as usize > bytes.len() / 2 {
                    return Err(err("Companion range"));
                }
                let vertices = part.v.size() / 72;
                if bytes[start as usize * 2..end as usize * 2]
                    .chunks_exact(2)
                    .any(|b| u64::from(u16::from_le_bytes([b[0], b[1]])) >= vertices)
                {
                    return Err(err("Companion index beyond material"));
                }
                Ok(start..end)
            };
            ranges.push([range(r[0], r[1])?, range(r[2], r[3])?]);
        }
        self.indices = Some(d.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("Original single companion LOD index asset"),
            usage: BufferUsages::INDEX,
            contents: bytes,
        }));
        self.ranges = ranges;
        Ok(())
    }
    pub fn companions(
        &mut self,
        d: &Device,
        q: &Queue,
        data: &[f32],
        near: u32,
        mid: u32,
    ) -> Result<(), JsValue> {
        if near > 7
            || mid > 7
            || near + mid > 7
            || data.len() != (near + mid) as usize * 65 * 16
            || !data.iter().all(|v| v.is_finite())
        {
            return Err(err("Invalid teaching flock poses"));
        }
        let mut at = 0;
        let mut b = 0;
        for (lod, n) in [near, mid].into_iter().enumerate() {
            let mut left = n;
            while left > 0 {
                if self.indices.is_none() {
                    return Err(err("No teaching flock indices"));
                }
                let count = left.min(3);
                if b == self.batches.len() {
                    let u = d.create_buffer(&BufferDescriptor {
                        label: Some("Up to three 62-joint rigs"),
                        size: 3 * 65 * 64,
                        usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
                        mapped_at_creation: false,
                    });
                    let g = d.create_bind_group(&BindGroupDescriptor {
                        label: None,
                        layout: &self.pipeline.get_bind_group_layout(1),
                        entries: &[BindGroupEntry {
                            binding: 0,
                            resource: u.as_entire_binding(),
                        }],
                    });
                    self.batches.push(Batch {
                        u,
                        b: g,
                        lod,
                        count,
                    });
                }
                let a = &mut self.batches[b];
                a.lod = lod;
                a.count = count;
                let end = at + count as usize * 65 * 16;
                q.write_buffer(&a.u, 0, bytemuck::cast_slice(&data[at..end]));
                left -= count;
                at = end;
                b += 1;
            }
        }
        for idle in &mut self.batches[b..] {
            idle.count = 0;
        }
        Ok(())
    }
    pub fn pose(&mut self, q: &Queue, data: &[f32]) -> Result<(), JsValue> {
        if data.is_empty() {
            self.visible = false;
            return Ok(());
        }
        if data.len() != 65 * 16 || !data.iter().all(|x| x.is_finite()) {
            return Err(err("Invalid authored bird pose"));
        }
        q.write_buffer(&self.uniform, 0, bytemuck::cast_slice(data));
        self.visible = true;
        Ok(())
    }
    pub fn draw<'a>(&'a self, p: &mut RenderPass<'a>) {
        if !self.visible || self.parts.is_empty() {
            return;
        }
        p.set_pipeline(&self.pipeline);
        p.set_bind_group(0, &self.frame, &[]);
        p.set_bind_group(1, &self.skin, &[]);
        for part in &self.parts {
            p.set_bind_group(2, &part.bind, &[]);
            p.set_vertex_buffer(0, part.v.slice(..));
            p.set_index_buffer(part.ix.slice(..), IndexFormat::Uint32);
            p.draw_indexed(0..part.n, 0, 0..1);
        }
        if let Some(indices) = &self.indices {
            p.set_index_buffer(indices.slice(..), IndexFormat::Uint16);
            for a in &self.batches {
                if a.count == 0 {
                    continue;
                }
                p.set_bind_group(1, &a.b, &[]);
                for (part, ranges) in self.parts.iter().zip(&self.ranges) {
                    let r = &ranges[a.lod];
                    if r.is_empty() {
                        continue;
                    }
                    p.set_vertex_buffer(0, part.v.slice(..));
                    p.set_bind_group(2, &part.bind, &[]);
                    p.draw_indexed(r.clone(), 0, 0..a.count);
                }
            }
        }
    }
}
