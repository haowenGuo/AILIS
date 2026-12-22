// Compile the untouched upstream algorithms, rather than testing a JS port
// against another JS reimplementation.
use std::io::{self, BufRead};

mod unified_exec {
    pub const UNIFIED_EXEC_OUTPUT_MAX_BYTES: usize = 1024 * 1024;
    pub fn format_output_omission_marker(bytes: usize) -> String {
        format!("... {bytes} bytes omitted ...")
    }
}

#[path = "../../third_party/codex-exec/0.159.0/codex-rs/core/src/unified_exec/head_tail_buffer.rs"]
mod head_tail_buffer;
#[path = "../../third_party/codex-exec/0.159.0/codex-rs/utils/string/src/truncate.rs"]
mod truncate;

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn unhex(text: &str) -> Vec<u8> {
    text.as_bytes().chunks_exact(2).map(|pair| {
        u8::from_str_radix(std::str::from_utf8(pair).unwrap(), 16).unwrap()
    }).collect()
}

fn buffer<const SIZE: usize>(groups: &str) -> String {
    let mut out = head_tail_buffer::HeadTailBuffer::<SIZE>::default();
    for group in groups.split(';') {
        let mut source = head_tail_buffer::HeadTailBuffer::<SIZE>::default();
        for chunk in group.split(',') { source.push_chunk(&unhex(chunk)); }
        out.push_buffer(source);
    }
    format!("{}|{}|{}", out.total_bytes(), out.omitted_bytes(), hex(&out.to_bytes_with_omission_marker()))
}

fn main() {
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        let mut fields = line.splitn(3, '|');
        let mode = fields.next().unwrap();
        let budget: usize = fields.next().unwrap().parse().unwrap();
        let data = fields.next().unwrap();
        let result = if mode == "truncate" {
            let bytes = unhex(data);
            let text = std::str::from_utf8(&bytes).unwrap();
            hex(truncate::truncate_middle_with_token_budget(text, budget).0.as_bytes())
        } else {
            match budget {
                0 => buffer::<0>(data),
                1 => buffer::<1>(data),
                2 => buffer::<2>(data),
                8 => buffer::<8>(data),
                16 => buffer::<16>(data),
                32 => buffer::<32>(data),
                1048576 => buffer::<1048576>(data),
                _ => panic!("unsupported reference budget"),
            }
        };
        println!("{result}");
    }
}
