use std::collections::HashMap;

struct Counter {
    counts: HashMap<String, u32>,
}

impl Counter {
    fn new() -> Self {
        Counter { counts: HashMap::new() }
    }
    fn add(&mut self, word: &str) {
        *self.counts.entry(word.to_string()).or_insert(0) += 1;
    }
}

fn main() {
    let mut c = Counter::new();
    let text = "a b a c b a";
    for w in text.split_whitespace() {
        c.add(w);
    }
    if let Some(n) = c.counts.get("a") {
        println!("a = {}", n);
    }
    let mut i = 0;
    while i < 3 {
        i += 1;
    }
}
