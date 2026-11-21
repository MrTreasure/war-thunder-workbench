// Run as a wt-unpack 0.5.1 example using its PC texture decoder.
use std::{collections::HashMap, fs, path::Path, sync::Arc};
use anyhow::{ensure, Context, Result};
use wt_unpack::{landclass::{decode_colormaps, GroundBaker, GroundMaterial, LandClassMaterial},
    level::Level, rendinst::{ResourceIndex, LAND_CLASS}, texlib::{Rgba, TextureLibrary}};

struct Detail {
    mask: Option<Rgba>,
    layers: Vec<(usize, Arc<Rgba>, f32, f32)>,
    size: [f32; 2],
    offset: [f32; 2],
}

fn detail_image(textures: &TextureLibrary, name: &str, limit: u32) -> Option<Rgba> {
    [name.to_owned(), format!("{name}$tq")].iter().find_map(|key| {
        textures.decode(key, limit).unwrap_or_else(|error| {
            eprintln!("Unable to decode ground detail {key}: {error:#}");
            None
        })
    })
}

fn luma([red, green, blue]: [f32; 3]) -> f32 {
    0.2126 * red + 0.7152 * green + 0.0722 * blue
}

fn sample(image: &Rgba, u: f32, v: f32) -> [f32; 3] {
    let px = u.rem_euclid(1.0) * image.width as f32 - 0.5;
    let py = v.rem_euclid(1.0) * image.height as f32 - 0.5;
    let (fx, fy) = (px - px.floor(), py - py.floor());
    let (left, top) = (px.floor() as i32, py.floor() as i32);
    let mut colour = [0.0; 3];
    for (dx, dy, w) in [(0, 0, (1.0-fx)*(1.0-fy)), (1, 0, fx*(1.0-fy)), (0, 1, (1.0-fx)*fy), (1, 1, fx*fy)] {
        let x = (left + dx).rem_euclid(image.width as i32) as usize;
        let y = (top + dy).rem_euclid(image.height as i32) as usize;
        let base = (y * image.width as usize + x) * 4;
        for (i, value) in colour.iter_mut().enumerate() { *value += w * f32::from(image.rgba[base + i]); }
    }
    colour
}

impl Detail {
    fn shade(&self, x: f32, z: f32) -> f32 {
        let [r, g, b] = self.mask.as_ref().map(|mask|
            sample(mask, (x - self.offset[0]) / self.size[0], -(z - self.offset[1]) / self.size[1])
        ).unwrap_or([0.0; 3]);
        let slots = [r, g, b, (255.0 - r - g - b).max(0.0), 255.0];
        let total = 255.0_f32.max(r + g + b);
        self.layers.iter().filter(|(slot, _, _, _)| slots[*slot] > 0.5).map(|(slot, image, tile, mean)|
            slots[*slot] / total * (luma(sample(image, x / tile, -z / tile)) - mean) / 255.0
        ).sum()
    }
}

fn load_detail(classes: &[Option<LandClassMaterial>], textures: &TextureLibrary, origin: [f32; 2]) -> Vec<Option<Detail>> {
    let mut images = HashMap::<&str, Option<(Arc<Rgba>, f32)>>::new();
    classes.iter().map(|class| {
        let class = class.as_ref()?;
        let mask = class.splat_map.as_deref().and_then(|name| detail_image(textures, name, 2048));
        let mut layers = Vec::new();
        for layer in &class.layers {
            let (Some(name), Some(tile)) = (layer.albedo.as_deref(), layer.tile_m.filter(|tile| *tile > 0.0)) else { continue; };
            let slot = match layer.slot.as_str() { "Red" => 0, "Green" => 1, "Blue" => 2, "Black" => 3, _ => 4 };
            if mask.is_none() && slot < 3 { continue; }
            if let Some((image, mean)) = images.entry(name).or_insert_with(|| {
                let image = detail_image(textures, name, 512)?;
                let sum: f64 = image.rgba.chunks_exact(4).map(|pixel| f64::from(luma([pixel[0] as f32, pixel[1] as f32, pixel[2] as f32]))).sum();
                let mean = (sum / (f64::from(image.width) * f64::from(image.height))) as f32;
                Some((Arc::new(image), mean))
            }) { layers.push((slot, Arc::clone(image), tile, *mean)); }
        }
        if layers.is_empty() { return None; }
        println!("{}: {} original detail layers", class.name, layers.len());
        Some(Detail { mask, layers, size: class.size, offset: [origin[0] + class.offset[0], origin[1] + class.offset[1]] })
    }).collect()
}

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    ensure!(args.len() == 3, "export_garage_ground GAME_ROOT LEVEL_BIN OUTPUT_PNG");
    let game = Path::new(&args[0]);
    let bytes = fs::read(&args[1])?;
    let level = Level::parse(&bytes)?;
    let resources = ResourceIndex::build(game, &[LAND_CLASS])?;
    let material = GroundMaterial::load(&level, &resources)?.context("missing ground classes")?;
    let weights = material.weights.context("missing original terrain blend weights")?;
    let textures = TextureLibrary::open(game)?;
    let colours = decode_colormaps(&material.classes, &textures, 512, &mut |warning| eprintln!("{warning}"));
    ensure!(colours.iter().all(Option::is_some), "missing original terrain colours");
    let origin = weights.origin;
    let baker = GroundBaker::new(weights, &material.classes, colours, origin);
    // Dagor X/Z: includes both vehicle stands; keep this in sync with prepare-garage.py.
    let mut picture = baker.bake([-416.0, -1024.0, 368.0, -288.0], 0.5);
    let details = load_detail(&material.classes, &textures, origin);
    ensure!(details.iter().any(Option::is_some), "no original terrain detail could be decoded");
    let mut weights = Vec::new();
    for (i, pixel) in picture.rgba.chunks_exact_mut(4).enumerate() {
        let x = -416.0 + (i % picture.width as usize) as f32 * 0.5 + 0.25;
        let z = -1024.0 + (i / picture.width as usize) as f32 * 0.5 + 0.25;
        baker.weights().at(x, z, &mut weights);
        let variation: f32 = weights.iter().filter(|(_, w)| *w > 0.002).filter_map(|(id, w)|
            details.get(*id as usize)?.as_ref().map(|detail| w * detail.shade(x, z))).sum();
        let modulation = (1.0 + 1.4 * variation).clamp(0.67, 1.28);
        for channel in &mut pixel[..3] { *channel = (f32::from(*channel) * modulation).round().min(255.0) as u8; }
    }
    ensure!(picture.rgba.chunks_exact(4).all(|pixel| pixel[3] == 255), "incomplete terrain colour coverage");
    let mut encoder = png::Encoder::new(fs::File::create(&args[2])?, picture.width, picture.height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header()?.write_image_data(&picture.rgba)?;
    println!("{} × {} original terrain colours", picture.width, picture.height);
    Ok(())
}
