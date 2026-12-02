#!/bin/bash
NAME="world"

greet() {
  echo "Hello $1"
}

for f in a b c; do
  greet "$f"
done

if [ "$NAME" = "world" ]; then
  echo "default"
else
  echo "custom"
fi
