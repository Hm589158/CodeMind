function result = squares(n)
  result = zeros(1, n);
  for i = 1:n
    result(i) = i^2;
  end
  if n > 3
    disp('large');
  end
end
