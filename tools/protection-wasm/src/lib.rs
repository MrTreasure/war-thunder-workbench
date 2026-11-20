#![allow(dead_code)]
#[path = "../vendor/blk.rs"] mod blk;
#[path = "../vendor/bytes.rs"] mod bytes;
#[path = "../vendor/unzstd.rs"] mod unzstd;
#[path = "../vendor/camo.rs"] mod camo;
#[path = "../vendor/collision.rs"] mod collision;
#[path = "../vendor/level.rs"] mod level;
use anyhow::{anyhow, ensure, Context, Result};
use serde_json::{json, Value};
use std::{cell::RefCell, collections::HashMap};
use wt_formats::{dynmodel::DynModel, geom_node_tree::GeomNodeTree, grp::{GrpPack, class_id}, dxp::DxpPack, ddsx::{DdsxHeader, Texture}};
thread_local! { static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) }; }
const LIMIT: usize = 256 * 1024 * 1024;

#[no_mangle] pub extern "C" fn allocate(length: usize) -> *mut u8 {
    if length > LIMIT { return std::ptr::null_mut(); }
    let bytes = vec![0u8; length].into_boxed_slice(); Box::into_raw(bytes) as *mut u8
}
#[no_mangle] pub unsafe extern "C" fn deallocate(pointer: *mut u8, length: usize) {
    if !pointer.is_null() { drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, length))); }
}
#[no_mangle] pub extern "C" fn output_pointer() -> *const u8 { OUTPUT.with(|o| o.borrow().as_ptr()) }
#[no_mangle] pub extern "C" fn output_length() -> usize { OUTPUT.with(|o| o.borrow().len()) }
#[no_mangle] pub unsafe extern "C" fn decode(operation: u32, pointer: *const u8, length: usize, args: *const u8, args_length: usize) -> u32 {
    if length > LIMIT || args_length > 4 * 1024 * 1024 { return 0; }
    let result = (|| -> Result<(Value, Vec<u8>)> {
        let options: Value = serde_json::from_slice(std::slice::from_raw_parts(args, args_length))?;
        let input = std::slice::from_raw_parts(pointer, length);
        match operation { 0 => descriptors(input, &options), 1 => model(input, &options), 2 => texture_index(input),
            3 => texture(input, &options), 4 => collision(input, &options), 5 => bake(input, &options), _ => Err(anyhow!("Unknown decoder operation")) }
    })();
    let (ok, metadata, binary) = match result { Ok((m,b)) => (1,m,b), Err(e) => (0,json!({"error":format!("{e:#}")}),Vec::new()) };
    let mut header = serde_json::to_vec(&metadata).unwrap(); while header.len()%4 != 0 { header.push(b' '); }
    let mut out = Vec::with_capacity(4 + header.len() + binary.len()); out.extend_from_slice(&(header.len() as u32).to_le_bytes());out.extend(header);out.extend(binary);
    OUTPUT.with(|o| *o.borrow_mut()=out); ok
}
fn name(o:&Value)->Result<&str>{o["model"].as_str().context("Missing model name")}
fn descriptors(raw:&[u8],o:&Value)->Result<(Value,Vec<u8>)>{
    let root=blk::parse(raw,None)?; let model=name(o)?;
    let d=root.blocks.iter().find(|b|b.name==model).context("Model descriptor missing")?;
    let names:Vec<String>=d.blocks.iter().find(|b|b.name=="tex").map(|b|b.params.iter().filter_map(|(_,v)|if let blk::Value::Str(s)=v{Some(s.trim_end_matches('*').into())}else{None}).collect()).unwrap_or_default();
    let mut materials=Vec::new(); let mut rigid=0;
    for key in ["matR","matS"] {if let Some(list)=d.blocks.iter().find(|b|b.name==key){
        if key=="matR"{rigid=list.blocks.len();}
        for (index,m) in list.blocks.iter().enumerate(){
            let get=|k:&str|m.params.iter().find(|(n,_)|n==k).map(|(_,v)|v);
            let tex=|k:&str|match get(k){Some(blk::Value::Int(i))=>names.get(*i as usize).cloned(),_=>None};
            let class=match get("cls"){Some(blk::Value::Str(s))=>s.as_str(),_=>""};
            let par=match get("par"){Some(blk::Value::Str(s))=>s.as_str(),_=>""};
            let atest=par.lines().find_map(|s|s.trim().strip_prefix("atest")?.trim_start().strip_prefix('=')?.trim().parse::<u32>().ok());
            let blend=class.contains("glass")||class.ends_with("alpha_blend")||class=="aces_weapon_fire"||class=="propeller_side";
            let cutoff=atest.filter(|n|*n>0).map(|n|n.min(255) as f32/255.).or_else(||if class.contains("atest")&&atest!=Some(0){Some(0.5)}else{None});
            materials.push(json!({"name":format!("{key}{index}_{class}"),"class":class,"color":tex("t0"),"camo":tex("t1").filter(|s|class.contains("masked")&&s.contains("_camo")),"occlusion":tex("t3").filter(|s|s.ends_with("_ao")),"normal":tex("t2").filter(|s|s.ends_with("_n")),"doubleSided":matches!(get("two_sided"),Some(blk::Value::Bool(true))),"blend":blend,"cutoff":cutoff}));
        }
    }}
    Ok((json!({"model":model,"rigidMaterials":rigid,"materials":materials}),Vec::new()))
}
fn floats(binary:&mut Vec<u8>,values:impl Iterator<Item=f32>)->Value{let start=binary.len();for v in values{binary.extend_from_slice(&v.to_le_bytes());}json!({"offset":start,"count":(binary.len()-start)/4})}
fn integers(binary:&mut Vec<u8>,values:&[u32])->Value{let start=binary.len();for v in values{binary.extend_from_slice(&v.to_le_bytes());}json!({"offset":start,"count":values.len()})}
fn transform(m:&[f32;16],p:[f32;3],w:f32)->[f32;3]{[0,1,2].map(|i|m[i]*p[0]+m[4+i]*p[1]+m[8+i]*p[2]+m[12+i]*w)}
fn norm(v:[f32;3])->[f32;3]{let l=(v.iter().map(|x|x*x).sum::<f32>()).sqrt();if l>0.{v.map(|x|x/l)}else{[0.,1.,0.]}}
fn mirror(p:[f32;3])->[f32;3]{[p[0],p[1],-p[2]]}
fn normal(m:&[f32;16],n:[f32;3])->[f32;3]{
    let a=[m[0],m[1],m[2]];let b=[m[4],m[5],m[6]];let c=[m[8],m[9],m[10]];
    let cross=|a:[f32;3],b:[f32;3]|[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    let ca=cross(b,c);let cb=cross(c,a);let cc=cross(a,b);let det=a[0]*ca[0]+a[1]*ca[1]+a[2]*ca[2];
    if det.abs()<1e-12{return norm(transform(m,n,0.));}norm([0,1,2].map(|i|(ca[i]*n[0]+cb[i]*n[1]+cc[i]*n[2])/det))
}
fn model(raw:&[u8],o:&Value)->Result<(Value,Vec<u8>)>{
    let n=name(o)?;let pack=GrpPack::parse(raw)?;
    let find=|n:&str,c:u32|pack.find(n,c).map(|r|r.data()).with_context(||format!("Missing resource {n}"));
    let model=DynModel::parse(find(n,class_id::DYN_MODEL)?)?;
    let tree=GeomNodeTree::parse(find(&format!("{n}_skeleton"),class_id::GEOM_NODE_TREE)?)?;
    let lod_index=o["lod"].as_u64().unwrap_or(1) as usize;let lod=model.lods.get(lod_index).or_else(||model.lods.first()).context("No model LOD")?;
    let rigid=o["rigidMaterials"].as_u64().context("Missing rigid material count")? as usize;
    let total=o["materialCount"].as_u64().context("Missing material count")? as usize;
    const ID:[f32;16]=[1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,1.];
    let mut binary=Vec::new();let mut meshes=Vec::new();
    for (node,elems,vd,base,placed) in lod.rigids.iter().map(|r|(&r.node,&r.elems,&model.vdata,0,true)).chain(lod.skins.iter().map(|s|(&s.node,&s.elems,&model.skin_vdata,rigid,false))){
        let skeleton=tree.find(node);ensure!(skeleton.is_some()||node=="@root","Missing skeleton node {node}");let matrix=if placed{skeleton.map(|s|&s.wtm).unwrap_or(&ID)}else{&ID};
        for e in elems{ensure!(base+e.material<total,"Invalid material index");let data=&vd[e.vdata];let mut map=HashMap::new();let(mut pos,mut nrm,mut uv,mut uv1,mut indices)=(Vec::new(),Vec::new(),Vec::new(),Vec::new(),Vec::new());
            for tri in data.indices[e.first_index..e.first_index+e.triangles*3].chunks_exact(3){for i in [tri[0],tri[2],tri[1]]{
                let src=i as usize+e.base_vertex;let next=pos.len() as u32;let dst=if let Some(i)=map.get(&src){*i}else{let v=model.vertex(data,src)?;pos.push(mirror(transform(matrix,v.pos,1.)));nrm.push(mirror(normal(matrix,v.normal)));uv.push(v.uv);uv1.push(v.uv1);map.insert(src,next);next};indices.push(dst);
            }}
            let mut score=0i64;for t in indices.chunks_exact(3){let(a,b,c)=(pos[t[0]as usize],pos[t[1]as usize],pos[t[2]as usize]);let u=[0,1,2].map(|i|b[i]-a[i]);let v=[0,1,2].map(|i|c[i]-a[i]);let cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];let dot:f32=(0..3).map(|i|cross[i]*(nrm[t[0]as usize][i]+nrm[t[1]as usize][i]+nrm[t[2]as usize][i])).sum();score+=if dot<0.{-1}else{1};}if score<0{for t in indices.chunks_exact_mut(3){t.swap(1,2);}}
            meshes.push(json!({"node":node,"material":base+e.material,"positions":floats(&mut binary,pos.iter().flatten().copied()),"normals":floats(&mut binary,nrm.iter().flatten().copied()),"uv":floats(&mut binary,uv.iter().flatten().copied()),"uv1":floats(&mut binary,uv1.iter().flatten().copied()),"indices":integers(&mut binary,&indices),"hasUv1":data.has_uv1(),"skinned":!placed}));
        }
    }
    let nodes:Vec<Value>=tree.nodes.iter().map(|n|json!({"name":n.name,"parent":n.parent,"pivot":mirror([n.wtm[12],n.wtm[13],n.wtm[14]])})).collect();
    Ok((json!({"meshes":meshes,"nodes":nodes,"lod":lod_index,"lodCount":model.lods.len()}),binary))
}
fn u32_at(raw:&[u8],offset:usize)->Result<usize>{Ok(u32::from_le_bytes(raw.get(offset..offset+4).context("Truncated table")?.try_into()?)as usize)}
fn texture_index(raw:&[u8])->Result<(Value,Vec<u8>)>{
    let pack=DxpPack::parse(raw)?;let headers=u32_at(raw,0x20)?+16;let records=u32_at(raw,0x30)?+16;
    let textures:Vec<Value>=pack.entries.iter().enumerate().filter(|(_,e)|!e.header.is_empty()).map(|(i,e)|{
        let offset=u32_at(raw,records+i*24+12)?;let size=u32_at(raw,records+i*24+16)?;Ok(json!({"name":e.name.split('*').next().unwrap_or(&e.name),"offset":offset,"size":if size>0{size}else{e.header.mem_size as usize},"header":raw.get(headers+i*32..headers+(i+1)*32).context("Missing DDSx header")?}))
    }).collect::<Result<_>>()?;Ok((json!({"textures":textures}),Vec::new()))
}
fn texture(raw:&[u8],o:&Value)->Result<(Value,Vec<u8>)>{
    let header:Vec<u8>=o["header"].as_array().context("Missing texture header")?.iter().map(|v|v.as_u64().unwrap_or(0)as u8).collect();let texture=Texture::from_ddsx(DdsxHeader::parse(&header)?,raw)?;let(mut w,mut h)=(texture.width(),texture.height());ensure!(w<=16384&&h<=16384,"Texture dimensions too large");let mut rgba=texture.to_rgba()?;let max=o["maxEdge"].as_u64().unwrap_or(1024).clamp(64,2048)as u32;
    while w.max(h)>max{let(nw,nh)=((w/2).max(1),(h/2).max(1));let mut out=vec![0u8;(nw*nh*4)as usize];for y in 0..nh{for x in 0..nw{for c in 0..4{let at=|dx:u32,dy:u32|rgba[(((2*y+dy).min(h-1)*w+(2*x+dx).min(w-1))*4+c)as usize]as u32;out[((y*nw+x)*4+c)as usize]=((at(0,0)+at(1,0)+at(0,1)+at(1,1)+2)/4)as u8;}}}rgba=out;w=nw;h=nh;}
    Ok((json!({"width":w,"height":h}),rgba))
}
fn collision(raw:&[u8],o:&Value)->Result<(Value,Vec<u8>)>{
    let n=format!("{}_collision",name(o)?);let pack=GrpPack::parse(raw)?;let resource=pack.find(&n,collision::COLLISION).context("Missing collision")?;let c=collision::Collision::parse(&n,resource.data())?;
    let nodes:Vec<Value>=c.nodes.iter().map(|n|json!({"name":n.name,"kind":format!("{:?}",n.kind),"behavior":n.behavior,"transform":n.tm,"positions":n.positions,"indices":n.indices,"bounds":n.bbox})).collect();
    Ok((json!({"resource":n,"nodes":nodes}),Vec::new()))
}
fn bake(raw:&[u8],o:&Value)->Result<(Value,Vec<u8>)>{
    let image=|v:&Value|->Result<camo::Image<'_>>{let offset=v["offset"].as_u64().context("Missing image offset")?as usize;let w=v["width"].as_u64().context("Missing width")?as usize;let h=v["height"].as_u64().context("Missing height")?as usize;ensure!(w<=2048&&h<=2048,"Image too large");Ok(camo::Image{width:w,height:h,rgba:raw.get(offset..offset+w*h*4).context("Missing image bytes")?})};
    let color=image(&o["color"])?;let camouflage=if o["camo"].is_object(){Some(image(&o["camo"])?)}else{None};let ao=if o["ao"].is_object(){Some(image(&o["ao"])?)}else{None};
    let offset=o["trianglesOffset"].as_u64().context("Missing UV data")?as usize;let count=o["triangleCount"].as_u64().context("Missing UV count")?as usize;ensure!(count<=500000,"Too many UV triangles");let bytes=raw.get(offset..offset+count*48).context("Missing UV data")?;let mut triangles=Vec::with_capacity(count);for t in bytes.chunks_exact(48){let mut triangle=[[0f32;4];3];for i in 0..12{triangle[i/4][i%4]=f32::from_le_bytes(t[i*4..i*4+4].try_into()?);}triangles.push(triangle);}
    let mut output=color.rgba.to_vec();camo::bake(&mut output,color.width,color.height,camouflage.as_ref(),ao.as_ref(),&triangles,o["opaque"].as_bool().unwrap_or(true))?;
    Ok((json!({"width":color.width,"height":color.height}),output))
}
