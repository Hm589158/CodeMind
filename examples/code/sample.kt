data class Point(val x: Int, val y: Int)

open class Shape { open fun area(): Double = 0.0 }

class Rect(val w: Double, val h: Double) : Shape() {
    override fun area(): Double = w * h
}

fun maxOf(a: Int, b: Int): Int {
    if (a > b) {
        return a
    } else {
        return b
    }
}

fun main() {
    val p = Point(1, 2)
    for (i in 1..3) {
        println(maxOf(i, p.y))
    }
    println(Rect(2.0, 3.0).area())
}
