class Greeter
  def initialize(name)
    @name = name
  end

  def greet(times)
    times.times do |i|
      puts "Hello #{@name} #{i}"
    end
  end
end

def even?(n)
  if n % 2 == 0
    true
  else
    false
  end
end

g = Greeter.new("Lina")
g.greet(2)
puts even?(4)
