// Run as a wt-unpack 0.5.1 example using its PC texture decoder.
use std::{fs, path::Path};
use anyhow::{ensure, Context, Result};
use wt_unpack::{landclass::{decode_colormaps, GroundBaker, GroundMaterial},
    level::Level, rendinst::{ResourceIndex, LAND_CLASS}, texlib::TextureLibrary};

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
    let picture = baker.bake([-416.0, -1024.0, 368.0, -288.0], 0.5);
    ensure!(picture.rgba.chunks_exact(4).all(|pixel| pixel[3] == 255), "incomplete terrain colour coverage");
    let mut encoder = png::Encoder::new(fs::File::create(&args[2])?, picture.width, picture.height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header()?.write_image_data(&picture.rgba)?;
    println!("{} × {} original terrain colours", picture.width, picture.height);
    Ok(())
}
