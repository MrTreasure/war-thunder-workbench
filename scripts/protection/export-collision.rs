use serde_json::json;
use wt_formats::grp::GrpPack;
use wt_unpack::collision::Collision;
fn main() -> Result<(), Box<dyn std::error::Error>> {
 let a: Vec<String> = std::env::args().collect();
 if a.len()!=3 {return Err("usage: export_protection pack resource".into());}
 let bytes=std::fs::read(&a[1])?;
 let pack=GrpPack::parse(&bytes)?;
 let r=pack.find(&a[2],0xACE50000).ok_or("collision missing")?;
 let c=Collision::parse(&a[2],r.data())?;
 let nodes:Vec<_>=c.nodes.iter().map(|n|json!({"name":n.name,"kind":format!("{:?}",n.kind),"materials":n.materials,"behavior":n.behavior,"transform":n.tm,"bounds":n.bbox,"positions":n.positions,"indices":n.indices})).collect();
 println!("{}",json!({"resource":a[2],"bounds":c.bbox,"nodes":nodes})); Ok(())
}
