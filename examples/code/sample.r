scores <- c(90, 75, 60)
grade <- function(s) {
  if (s >= 85) {
    return("A")
  } else {
    return("B")
  }
}
for (s in scores) {
  print(grade(s))
}
