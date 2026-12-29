// Behaviour shared by both releases. Only the markup changes between v1 and v2.
const cart = () => JSON.parse(localStorage.getItem('cart') || '[]');
const post = (path, body) => fetch(path, { method: 'POST', body: JSON.stringify(body) });

function showCart() {
  const count = document.querySelector('[data-testid=cart-count]');
  if (count) count.textContent = cart().length;
  const lines = document.querySelector('[data-testid=cart-lines]');
  if (lines) lines.textContent = cart().join(', ') || 'Your cart is empty';
}
async function addToCart(name) {
  localStorage.setItem('cart', JSON.stringify([...cart(), name]));
  await post('/api/cart', { name });
  showCart();
}
function filterProducts(text) {
  document.querySelectorAll('.products li').forEach(li => {
    li.hidden = !li.querySelector('h3').textContent.toLowerCase().includes(text.toLowerCase());
  });
}
async function signUp(event) {
  event.preventDefault();
  await post('/api/subscribe', {});
  document.querySelector('[data-testid=subscribe-status]').textContent = 'Thanks for subscribing';
}
const openAddress = () => document.querySelector('dialog').showModal();
const closeAddress = () => document.querySelector('dialog').close();
async function saveAddress(event) {
  event.preventDefault();
  const street = document.querySelector('dialog input[type=text]').value;
  await post('/api/address', { street });
  document.querySelector('[data-testid=address]').textContent = street;
  closeAddress();
}
async function placeOrder() {
  await post('/api/orders', { items: cart() });
  localStorage.removeItem('cart');
  location.href = '/thanks';
}
document.addEventListener('DOMContentLoaded', showCart);
