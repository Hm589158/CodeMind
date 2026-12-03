const form = document.getElementById('order-form');
const message = document.getElementById('message');

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = document.getElementById('name').value;
  message.textContent = `Thank you, ${name}! Your order is ready at 8:00.`;
  message.hidden = false;
});
