// Pure WASM ABI. This module is shared by the browser Worker and offline checks.
// Every result owns its bytes: growing WASM memory must never detach a caller's data.
export async function createNativeDecoder(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const api = instance.exports;
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  return function decode(operation, input, options = {}) {
    const data = input instanceof Uint8Array ? input : new Uint8Array(input);
    const args = encoder.encode(JSON.stringify(options));
    if (data.byteLength > 256 * 1024 * 1024 || args.byteLength > 4 * 1024 * 1024)
      throw Error("原始资源超过解码内存限制");
    const pointer = api.allocate(data.byteLength), argPointer = api.allocate(args.byteLength);
    try {
      if (!pointer || !argPointer) throw Error("解码内存分配失败");
      new Uint8Array(api.memory.buffer, pointer, data.byteLength).set(data);
      new Uint8Array(api.memory.buffer, argPointer, args.byteLength).set(args);
      const ok = api.decode(operation, pointer, data.byteLength, argPointer, args.byteLength);
      const output = new Uint8Array(api.memory.buffer, api.output_pointer(), api.output_length()).slice();
      if (output.byteLength < 4) throw Error("原始资源解码未返回有效结果");
      const size = new DataView(output.buffer).getUint32(0, true);
      if (size > output.byteLength - 4) throw Error("原始资源解码结果损坏");
      const metadata = JSON.parse(decoder.decode(output.subarray(4, 4 + size)));
      if (!ok) throw Error(metadata.error || "原始资源解码失败");
      return { metadata, binary: output.slice(4 + size) };
    } finally {
      if (pointer) api.deallocate(pointer, data.byteLength);
      if (argPointer) api.deallocate(argPointer, args.byteLength);
    }
  };
}
