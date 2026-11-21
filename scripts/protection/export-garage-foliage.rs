// Run as a wt-unpack 0.5.1 example. Recover the War Thunder foliage t1 mask
// separately from t0; the placed-object exporter only exports the latter.
use anyhow::{ensure, Context, Result};
use md5::{Digest, Md5};
use serde_json::json;
use std::{collections::{BTreeMap, BTreeSet}, fs, path::Path};
use wt_unpack::{blk::Value, rendinst::model_descs_where, texlib::{texture_key, TextureLibrary}};

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    ensure!(args.len() == 2, "export_garage_foliage GAME_ROOT OUTPUT_DIR");
    let game = Path::new(&args[0]);
    let output = Path::new(&args[1]);
    fs::create_dir_all(output)?;
    let descriptors = model_descs_where(game, |name| name.starts_with("tree_"))?;
    let mut pairs = BTreeMap::<String, BTreeSet<String>>::new();
    for desc in descriptors.values() {
        let Some(textures) = desc.blocks.iter().find(|block| block.name == "tex") else { continue };
        let Some(materials) = desc.blocks.iter().find(|block| block.name == "mat") else { continue };
        let names: Vec<_> = textures.params.iter().filter_map(|(_, value)| match value {
            Value::Str(name) => Some(texture_key(name)), _ => None,
        }).collect();
        for material in &materials.blocks {
            let tree = material.params.iter().any(|(key, value)| key == "cls" && matches!(value, Value::Str(kind) if kind == "rendinst_tree_colored"));
            if !tree { continue; }
            let lookup = |slot: &str| material.params.iter().find_map(|(key, value)| match value {
                Value::Int(index) if key == slot => names.get(*index as usize).copied(), _ => None,
            });
            let (Some(diffuse), Some(mask)) = (lookup("t0"), lookup("t1")) else { continue };
            if mask.ends_with("_a") { pairs.entry(diffuse.to_owned()).or_default().insert(mask.to_owned()); }
        }
    }
    let library = TextureLibrary::open(game)?;
    let mut index = BTreeMap::new();
    for (diffuse, masks) in pairs {
        // Do not choose a mask when different materials reuse a colour map with different masks.
        if masks.len() != 1 { continue; }
        let mask = masks.first().context("missing foliage mask reference")?;
        let (Some(colour), Some(opacity)) = (library.decode(&diffuse, 512)?, library.decode(mask, 512)?) else { continue; };
        // Matches the placed-object exporter's decoded-image identity, not a security digest.
        let mut hash = Md5::new();
        hash.update(colour.width.to_le_bytes()); hash.update(colour.height.to_le_bytes()); hash.update(&colour.rgba);
        let key = format!("{:x}", hash.finalize());
        let pixels = (opacity.width * opacity.height) as usize;
        let channel = (0..4).find(|channel| {
            let below = opacity.rgba.chunks_exact(4).filter(|p| p[*channel] < 127).count();
            below > pixels / 20 && pixels - below > pixels / 20
        });
        let Some(channel) = channel else { continue; };
        let file = format!("{key}.png");
        let grayscale: Vec<u8> = opacity.rgba.chunks_exact(4).map(|p| p[channel]).collect();
        let mut encoder = png::Encoder::new(fs::File::create(output.join(&file))?, opacity.width, opacity.height);
        encoder.set_color(png::ColorType::Grayscale);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.write_header()?.write_image_data(&grayscale)?;
        ensure!(index.insert(key, json!({"diffuse": diffuse, "mask": mask, "file": file, "channel": channel})).is_none(), "ambiguous decoded foliage texture identity");
    }
    ensure!(!index.is_empty(), "no valid original foliage masks");
    println!("{} original foliage opacity maps", index.len());
    fs::write(output.join("index.json"), serde_json::to_vec(&index)?)?;
    Ok(())
}
