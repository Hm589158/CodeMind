<?php
class User {
    private $name;
    public function __construct($name) { $this->name = $name; }
    public function greet() { return "Hello " . $this->name; }
}

function countVowels($s) {
    $n = 0;
    foreach (str_split($s) as $ch) {
        if (in_array($ch, ['a','e','i','o','u'])) {
            $n++;
        }
    }
    return $n;
}

$u = new User("Omar");
echo $u->greet();
echo countVowels("education");
