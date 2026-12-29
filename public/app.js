let cart = JSON.parse(localStorage.getItem('techgear_cart') || '[]');
let currentUser = JSON.parse(localStorage.getItem('techgear_user') || 'null');
let discountPercent = 0;
let currentProduct = null;
let ws = null;
let detailQty = 1;
let pendingOrderData = null;
let verifiedProfileResetCode = '';

document.addEventListener('DOMContentLoaded', () => {
  updateUserHeader();
  updateCartBadge();
  loadHomeSections(1, 1);
  initWebSocket();
});

function showSection(secName) {
  document.querySelectorAll('.page-sec').forEach(el => el.classList.add('hidden'));
  const target = document.getElementById(`sec-${secName}`);
  if (target) target.classList.remove('hidden');

  if (secName === 'catalog') loadCatalog(1);
  if (secName === 'cart') renderCart();
  if (secName === 'orders') loadOrders();
  if (secName === 'profile') renderProfile();
}

function updateUserHeader() {
  const area = document.getElementById('top-user-area');
  if (!area) return;
  if (currentUser) {
    area.innerHTML = `
      <span>Xin chào, <strong>${currentUser.fullName}</strong> (⭐ ${currentUser.loyaltyPoints || 0} điểm) | </span>
      <a href="#" onclick="openLogoutModal(event)" style="color: #ffeb3b; text-decoration: none; font-weight: bold;">Đăng Xuất</a>
    `;
  } else {
    area.innerHTML = `<a href="/login" style="color: white; text-decoration: none; font-weight: bold;">Đăng Nhập / Đăng Ký</a>`;
  }
}

function getDefaultUserAddress(user) {
  if (!user || !Array.isArray(user.addresses) || user.addresses.length === 0) return null;
  return user.addresses.find(a => a.isDefault) || user.addresses[0];
}

// 1. LANDING PAGE & PAGINATION
async function loadHomeSections(newPage = 1, bestPage = 1) {
  const res = await fetch(`/api/products?page=${newPage}&limit=4`);
  const data = await res.json();
  if (data.success) {
    renderGrid('home-new-grid', data.products);
    renderPagination('home-new-pagination', data.currentPage, data.totalPages, (p) => loadHomeSections(p, bestPage));
  }

  const resAll = await fetch('/api/products?limit=50');
  const dataAll = await resAll.json();
  if (dataAll.success) {
    const all = dataAll.products || [];
    const bestList = all.filter(p => p.isBestSeller);
    const bestLimit = 4;
    const bestTotalPages = Math.max(1, Math.ceil(bestList.length / bestLimit));
    const bestSlice = bestList.slice((bestPage - 1) * bestLimit, bestPage * bestLimit);

    renderGrid('home-best-grid', bestSlice);
    renderPagination('home-best-pagination', bestPage, bestTotalPages, (p) => loadHomeSections(newPage, p));

    renderGrid('home-laptop-grid', all.filter(p => p.category === 'Laptops'));
    renderGrid('home-monitor-grid', all.filter(p => p.category === 'Monitors'));
    renderGrid('home-storage-grid', all.filter(p => p.category === 'Storage'));
  }
}

function renderGrid(containerId, products) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!products || products.length === 0) {
    el.innerHTML = `<p style="padding: 15px;">Không có sản phẩm nào phù hợp.</p>`;
    return;
  }
  el.innerHTML = products.map(p => `
    <div class="product-card" onclick="openDetail('${p._id}')">
      <img src="${p.images[0]}" alt="${p.name}">
      <h3>${p.name}</h3>
      <div class="meta">Hãng: ${p.brand} | ${p.category}</div>
      <div class="price">${Number(p.price || 0).toLocaleString('vi-VN')} đ</div>
      <button class="btn-primary">Xem Chi Tiết</button>
    </div>
  `).join('');
}

function renderPagination(containerId, currentPage, totalPages, onPageSelect) {
  const el = document.getElementById(containerId);
  if (!el) return;
  window.__pagHandlers = window.__pagHandlers || {};
  window.__pagHandlers[containerId] = onPageSelect;

  let html = '';
  for (let i = 1; i <= Math.max(1, totalPages); i++) {
    html += `<button class="${i === currentPage ? 'active' : ''}" onclick="window.__pagHandlers['${containerId}'](${i})">${i}</button>`;
  }
  el.innerHTML = html;
}

// 2. CATALOG, FILTERING & SORTING
function filterByCategory(cat) {
  showSection('catalog');
  document.getElementById('cat-category').value = cat;
  loadCatalog(1);
}

function executeSearch() {
  showSection('catalog');
  loadCatalog(1);
}

async function loadCatalog(page = 1) {
  const search = document.getElementById('global-search')?.value || '';
  const category = document.getElementById('cat-category')?.value || '';
  const brand = document.getElementById('cat-brand')?.value || '';
  const minPrice = document.getElementById('cat-min')?.value || '';
  const maxPrice = document.getElementById('cat-max')?.value || '';
  const sort = document.getElementById('cat-sort')?.value || 'name_asc';

  const params = new URLSearchParams({ search, category, brand, minPrice, maxPrice, sort, page, limit: 4 });
  const res = await fetch(`/api/products?${params.toString()}`);
  const data = await res.json();
  if (data.success) {
    renderGrid('catalog-grid', data.products);
    renderPagination('catalog-pagination', data.currentPage, data.totalPages, loadCatalog);
  }
}

// 3. PRODUCT DETAIL & WEBSOCKET REVIEWS
function getVariantGroupLabel() {
  if (Array.isArray(currentProduct?.optionGroups) && currentProduct.optionGroups.length > 0) {
    return currentProduct.optionGroups.map(g => g.name).filter(Boolean).join(' / ');
  }
  return 'Phân Loại';
}

function renderVariantSelectorHtml() {
  const variants = Array.isArray(currentProduct?.variants) && currentProduct.variants.length > 0
    ? currentProduct.variants
    : [{ name: 'Tiêu Chuẩn', price: currentProduct?.price || 0, stock: 10, image: currentProduct?.images?.[0] || '' }];

  const first = variants[0];
  const groupLabel = getVariantGroupLabel();

  return `
    <div style="background: #fff8f6; border: 1px solid #ffe4dc; padding: 14px 16px; border-radius: 6px; margin-bottom: 16px;">
      <div style="display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap;">
        <span id="detail-variant-price" style="color: var(--shopee-orange); font-size: 26px; font-weight: bold;">
          ${Number(first.price || 0).toLocaleString('vi-VN')} đ
        </span>
        <span id="detail-variant-active-name" style="font-size: 13px; color: #555; background: #fff; padding: 3px 10px; border-radius: 4px; border: 1px solid #ffd5c8;">
          Đang chọn: <strong>${first.name}</strong>
        </span>
      </div>
    </div>

    <div style="margin-bottom: 16px;">
      <div style="display: flex; align-items: flex-start; gap: 16px; margin-bottom: 14px;">
        <span style="min-width: 90px; font-size: 14px; color: #666; padding-top: 8px;">${groupLabel}</span>
        <div style="display: flex; flex-wrap: wrap; gap: 8px; flex: 1;">
          ${variants.map((v, idx) => {
            const isOutOfStock = Number(v.stock ?? 0) <= 0;
            const isActive = idx === 0;
            return `
              <button
                type="button"
                class="variant-option-btn"
                onclick="selectVariantOption(${idx})"
                style="
                  display: inline-flex; align-items: center; gap: 8px;
                  padding: 8px 14px; border-radius: 4px; cursor: pointer;
                  font-size: 13px; font-weight: ${isActive ? '700' : '500'};
                  border: 1.5px solid ${isActive ? '#ee4d2d' : '#e0e0e0'};
                  background: ${isActive ? '#fff8f6' : '#fff'};
                  color: ${isActive ? '#ee4d2d' : '#333'};
                  opacity: ${isOutOfStock ? '0.55' : '1'};
                  transition: all 0.15s ease;
                "
              >
                <input type="radio" name="prod-variant" value="${idx}" ${isActive ? 'checked' : ''} style="display: none;">
                ${v.image ? `<img src="${v.image}" alt="${v.name}" style="width: 24px; height: 24px; object-fit: cover; border-radius: 3px; border: 1px solid #eee;">` : ''}
                <span>${v.name}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <div style="display: flex; align-items: center; gap: 16px; margin-top: 12px;">
        <span style="min-width: 90px; font-size: 14px; color: #666;">Số Lượng</span>
        <div style="display: inline-flex; align-items: center; border: 1px solid #ddd; border-radius: 4px; background: #fff;">
          <button type="button" onclick="changeDetailQty(-1)" style="width: 32px; height: 32px; border: none; background: transparent; cursor: pointer; font-size: 16px;">-</button>
          <input id="detail-qty-input" type="number" min="1" value="${detailQty}" onchange="setDetailQty(this.value)" style="width: 48px; height: 32px; border: none; border-left: 1px solid #eee; border-right: 1px solid #eee; text-align: center; font-weight: bold;">
          <button type="button" onclick="changeDetailQty(1)" style="width: 32px; height: 32px; border: none; background: transparent; cursor: pointer; font-size: 16px;">+</button>
        </div>
        <span id="detail-variant-stock" style="font-size: 13px; color: #666;">
          ${Number(first.stock ?? 0) > 0 ? `${first.stock} sản phẩm có sẵn` : 'Hết hàng'}
        </span>
      </div>
    </div>
  `;
}

function setDetailQty(val) {
  const variants = currentProduct?.variants || [];
  const idx = Number(document.querySelector('input[name="prod-variant"]:checked')?.value || 0);
  const maxStock = Math.max(1, Number(variants[idx]?.stock ?? 99));
  detailQty = Math.max(1, Math.min(maxStock, Math.floor(Number(val) || 1)));
  const input = document.getElementById('detail-qty-input');
  if (input) input.value = detailQty;
}

function changeDetailQty(delta) {
  setDetailQty(detailQty + delta);
}

async function openDetail(id) {
  const res = await fetch(`/api/products/${id}`);
  const data = await res.json();
  if (!data.success) return;

  currentProduct = data.product;
  detailQty = 1;
  showSection('detail');

  const mainImg = (currentProduct.variants && currentProduct.variants[0]?.image) || currentProduct.images[0] || '';
  const gallery = Array.from(new Set([
    ...(currentProduct.images || []),
    ...((currentProduct.variants || []).map(v => v.image).filter(Boolean))
  ]));

  const variants = Array.isArray(currentProduct.variants) && currentProduct.variants.length > 0 ? currentProduct.variants : [{ name: 'Tiêu Chuẩn', price: currentProduct.price || 0, stock: 0, image: currentProduct.images?.[0] || '' }];
  const initialStock = Number(variants[0]?.stock ?? 0);

  document.getElementById('detail-content').innerHTML = `
    <div class="detail-box">
      <div>
        <img id="main-detail-img" src="${mainImg}" style="width: 100%; height: 340px; object-fit: cover; border-radius: 6px; border: 1px solid #eee;">
        <div class="thumb-row">
          ${gallery.map(img => `<img src="${img}" onclick="document.getElementById('main-detail-img').src='${img}'" style="cursor:pointer;">`).join('')}
        </div>
      </div>
      <div>
        <h2 style="font-size: 22px; margin-bottom: 8px;">${currentProduct.name}</h2>
        <p style="color: #666; font-size: 14px; margin-bottom: 12px;">Thương hiệu: <strong>${currentProduct.brand}</strong> | Danh mục: <strong>${currentProduct.category}</strong><span id="detail-header-stock"> | Kho: <strong>${initialStock}</strong></span></p>
        <div style="white-space: pre-line; font-size: 14px; line-height: 1.6; color: #333; margin-bottom: 15px;">${currentProduct.shortDesc}</div>
        ${renderVariantSelectorHtml()}

        <div style="display: flex; gap: 12px; flex-wrap: wrap; margin-top: 18px;">
          <button type="button" class="btn-primary" style="padding: 13px 22px; font-size: 15px; background: #fff5f2; color: #ee4d2d; border: 1.5px solid #ee4d2d;" onclick="addToCart()">🛒 Thêm Vào Giỏ Hàng</button>
          <button type="button" class="btn-primary" style="padding: 13px 26px; font-size: 15px;" onclick="buyNowVariant()">Mua Ngay</button>
        </div>
      </div>
    </div>
  `;

  renderReviewsList();
}

function selectVariantOption(idx) {
  const variant = currentProduct?.variants?.[idx];
  if (!variant) return;

  const radio = document.querySelector(`input[name="prod-variant"][value="${idx}"]`);
  if (radio) radio.checked = true;

  document.querySelectorAll('.variant-option-btn').forEach((btn, i) => {
    const active = i === idx;
    btn.style.borderColor = active ? '#ee4d2d' : '#e0e0e0';
    btn.style.color = active ? '#ee4d2d' : '#333';
    btn.style.background = active ? '#fff8f6' : '#fff';
    btn.style.fontWeight = active ? '700' : '500';
  });
  
  const headerStockEl = document.getElementById('detail-header-stock');
  if (headerStockEl) {
    const stockNum = Number(variant.stock ?? 0);
    headerStockEl.innerHTML = ` | Còn lại: <strong>${stockNum}</strong> sản phẩm`;
  }

  if (variant.image) {
    const mainImg = document.getElementById('main-detail-img');
    if (mainImg) mainImg.src = variant.image;
  }

  const priceEl = document.getElementById('detail-variant-price');
  if (priceEl) {
    priceEl.textContent = `${Number(variant.price || 0).toLocaleString('vi-VN')} đ`;
  }

  const activeNameEl = document.getElementById('detail-variant-active-name');
  if (activeNameEl) {
    activeNameEl.innerHTML = `Đang chọn: <strong>${variant.name}</strong>`;
  }

  const stockEl = document.getElementById('detail-variant-stock');
  if (stockEl) {
    stockEl.textContent = Number(variant.stock ?? 0) > 0
      ? `${variant.stock} sản phẩm có sẵn`
      : 'Hết hàng';
  }

  setDetailQty(detailQty);
}

function renderReviewsList() {
  const container = document.getElementById('reviews-container');
  if (!container || !currentProduct) return;

  if (!currentProduct.reviews || currentProduct.reviews.length === 0) {
    container.innerHTML = '<p style="color: #888;">Chưa có bình luận nào cho sản phẩm này.</p>';
    return;
  }

  container.innerHTML = currentProduct.reviews.map(r => {
    const adminReplyHtml = r.adminReply
      ? `<div style="margin-top: 8px; margin-left: 15px; background: #f0f8ff; padding: 8px 12px; border-left: 3px solid #ee4d2d; font-size: 13px; border-radius: 4px; color: #222;">
           <strong style="color: #ee4d2d;">↳ Phản hồi từ TechGear PC:</strong> ${r.adminReply}
         </div>`
      : '';

    return `
      <div style="border-bottom: 1px solid #eee; padding: 12px 0;">
        <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
          <strong>${r.user}</strong>
          <span style="color: #f39c12;">${r.rating > 0 ? ' - ' + '⭐'.repeat(r.rating) : ''}</span>
        </div>
        <p style="margin-top: 4px; font-size: 14px; color: #333;">${r.comment}</p>
        ${adminReplyHtml}
      </div>
    `;
  }).join('');
}

function initWebSocket() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);
  ws.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (!currentProduct || String(msg.productId) !== String(currentProduct._id)) return;

      if (msg.type === 'NEW_REVIEW') {
        currentProduct.reviews = Array.isArray(currentProduct.reviews) ? currentProduct.reviews : [];
        const exists = currentProduct.reviews.some(r =>
          (msg.review?._id && r._id && String(r._id) === String(msg.review._id)) ||
          (r.user === msg.review?.user && r.comment === msg.review?.comment && String(r.createdAt) === String(msg.review?.createdAt))
        );
        if (!exists && msg.review) {
          currentProduct.reviews.unshift(msg.review);
        }
        renderReviewsList();
      } else if (msg.type === 'DELETE_REVIEW' && msg.reviewId) {
        currentProduct.reviews = (currentProduct.reviews || []).filter(
          r => String(r._id) !== String(msg.reviewId)
        );
        renderReviewsList();
      }
    } catch (err) {}
  };
}

async function postReview() {
  if (!currentUser) {
    alert('Vui lòng đăng nhập để gửi đánh giá sản phẩm!');
    window.open('/login', '_blank');
    return;
  }

  const comment = document.getElementById('rev-comment').value.trim();
  const rating = Number(document.getElementById('rev-rating').value);
  if (!comment) return alert('Vui lòng nhập nội dung bình luận!');

  const res = await fetch(`/api/products/${currentProduct._id}/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user: currentUser.fullName,
      rating,
      comment
    })
  });
  const data = await res.json();
  if (data.success) {
    document.getElementById('rev-comment').value = '';
    if (data.review) {
      currentProduct.reviews = Array.isArray(currentProduct.reviews) ? currentProduct.reviews : [];
      const exists = currentProduct.reviews.some(r => data.review._id && r._id && String(r._id) === String(data.review._id));
      if (!exists) {
        currentProduct.reviews.unshift(data.review);
      }
      renderReviewsList();
    }
    alert('Đánh giá sản phẩm thành công!');
  }
}

// 4. CART & CHECKOUT 
function addToCart(redirectToCart = false) {
  const checkedRadio = document.querySelector('input[name="prod-variant"]:checked');
  const idx = checkedRadio ? Number(checkedRadio.value) : 0;
  const variants = Array.isArray(currentProduct?.variants) && currentProduct.variants.length > 0
    ? currentProduct.variants
    : [{ name: 'Tiêu Chuẩn', price: currentProduct?.price || 0, stock: 10 }];
  const variant = variants[idx];
  if (!variant || Number(variant.stock ?? 0) <= 0) {
    return alert('Biến thể này đã hết hàng!');
  }

  const qtyToAdd = Math.max(1, Math.min(Number(variant.stock), Number(detailQty || 1)));
  const existing = cart.find(i => i.id === currentProduct._id && i.variantName === variant.name);
  if (existing) {
    existing.quantity = Math.min(Number(variant.stock), existing.quantity + qtyToAdd);
  } else {
    cart.push({
      id: currentProduct._id,
      name: currentProduct.name,
      variantName: variant.name,
      price: variant.price,
      quantity: qtyToAdd
    });
  }
  saveCart();
  if (redirectToCart) {
    showSection('cart');
  } else {
    alert(`Đã thêm ${qtyToAdd} sản phẩm (${variant.name}) vào giỏ hàng!`);
  }
}

function buyNowVariant() {
  addToCart(true);
}

function saveCart() {
  localStorage.setItem('techgear_cart', JSON.stringify(cart));
  updateCartBadge();
}

function updateCartBadge() {
  const totalQty = cart.reduce((s, i) => s + i.quantity, 0);
  const badge = document.getElementById('cart-badge');
  if (badge) badge.innerText = totalQty;
}

function renderCart() {
  const tbody = document.getElementById('cart-tbody');
  const addrSelect = document.getElementById('chk-address-select');
  const addrInput = document.getElementById('chk-address');

  if (!currentUser) {
    document.getElementById('chk-email').value = '';
    document.getElementById('chk-name').value = '';
    if (addrInput) addrInput.value = '';
    if (addrSelect) addrSelect.classList.add('hidden');
    document.getElementById('loyalty-box')?.classList.add('hidden');
  }
  if (currentUser) {
    document.getElementById('chk-email').value = currentUser.email;
    document.getElementById('chk-name').value = currentUser.fullName;

    const addresses = Array.isArray(currentUser.addresses) ? currentUser.addresses : [];
    const defaultAddr = getDefaultUserAddress(currentUser);

    if (addresses.length > 0) {
      if (addrSelect) {
        addrSelect.classList.remove('hidden');
        addrSelect.innerHTML = addresses.map((a, idx) => {
          const isDef = a.isDefault || (!addresses.some(x => x.isDefault) && idx === 0);
          return `
            <option value="${idx}" ${isDef ? 'selected' : ''}>
              ${isDef ? '[Mặc định] ' : ''}${a.recipient || currentUser.fullName} - ${a.address}
            </option>
          `;
        }).join('') + `<option value="custom">✏️ Nhập địa chỉ khác...</option>`;
      }
      if (addrInput && defaultAddr) {
        addrInput.value = defaultAddr.address;
      }
    } else if (addrSelect) {
      addrSelect.classList.add('hidden');
    }

    if (currentUser.loyaltyPoints > 0) {
      document.getElementById('loyalty-box').classList.remove('hidden');
      document.getElementById('avail-points').innerText = currentUser.loyaltyPoints;
      document.getElementById('avail-points-vnd').innerText = (currentUser.loyaltyPoints * 1000).toLocaleString('vi-VN') + ' đ';
    }
  } else if (addrSelect) {
    addrSelect.classList.add('hidden');
  }

  if (cart.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 20px;">Giỏ hàng của bạn đang trống.</td></tr>`;
    calcTotals(0);
    return;
  }

  let sub = 0;
  tbody.innerHTML = cart.map((item, i) => {
    const lineTotal = item.price * item.quantity;
    sub += lineTotal;
    return `
      <tr>
        <td><strong>${item.name}</strong></td>
        <td>${item.variantName}</td>
        <td>${Number(item.price).toLocaleString('vi-VN')} đ</td>
        <td>
          <button onclick="changeQty(${i}, -1)" style="padding: 2px 8px;">-</button>
          <span style="margin: 0 8px;">${item.quantity}</span>
          <button onclick="changeQty(${i}, 1)" style="padding: 2px 8px;">+</button>
        </td>
        <td style="color: var(--shopee-orange); font-weight: bold;">${lineTotal.toLocaleString('vi-VN')} đ</td>
        <td><button onclick="removeCartItem(${i})" style="color: red; background: none; border: none; cursor: pointer;">Xóa</button></td>
      </tr>
    `;
  }).join('');

  calcTotals(sub);
}

function onSelectSavedAddress(val) {
  const addrInput = document.getElementById('chk-address');
  if (!addrInput) return;
  if (val === 'custom') {
    addrInput.value = '';
    addrInput.focus();
    return;
  }
  const idx = Number(val);
  const chosen = currentUser?.addresses?.[idx];
  if (chosen) {
    addrInput.value = chosen.address;
  }
}

function changeQty(idx, delta) {
  cart[idx].quantity += delta;
  if (cart[idx].quantity <= 0) cart.splice(idx, 1);
  saveCart();
  renderCart();
}

function removeCartItem(idx) {
  cart.splice(idx, 1);
  saveCart();
  renderCart();
}

function calcTotals(sub) {
  const disc = Math.round((sub * discountPercent) / 100);
  const usePts = document.getElementById('chk-use-points')?.checked;
  const ptsDisc = (usePts && currentUser) ? currentUser.loyaltyPoints * 1000 : 0;
  const tax = Math.round(sub * 0.1);
  const ship = sub > 0 ? 30000 : 0;
  const total = Math.max(0, sub - disc - ptsDisc + tax + ship);

  document.getElementById('val-sub').innerText = sub.toLocaleString('vi-VN') + ' đ';
  document.getElementById('val-disc').innerText = '-' + (disc + ptsDisc).toLocaleString('vi-VN') + ' đ';
  document.getElementById('val-tax').innerText = tax.toLocaleString('vi-VN') + ' đ';
  document.getElementById('val-total').innerText = total.toLocaleString('vi-VN') + ' đ';
}

async function checkCoupon() {
  const code = document.getElementById('chk-coupon').value.trim();
  const statusEl = document.getElementById('coupon-status');
  const res = await fetch('/api/orders/validate-discount', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code })
  });
  const data = await res.json();
  if (data.success) {
    discountPercent = data.discountPercent;
    statusEl.style.color = 'green';
    statusEl.innerText = data.message;
  } else {
    discountPercent = 0;
    statusEl.style.color = 'red';
    statusEl.innerText = data.message;
  }
  renderCart();
}

async function submitCheckout() {
  if (!currentUser) {
    alert('Vui lòng đăng nhập tài khoản trước khi đặt hàng!');
    window.location.href = '/login';
    return;
  }

  if (cart.length === 0) return alert('Giỏ hàng trống!');
  if (cart.length === 0) return alert('Giỏ hàng trống!');
  const customerEmail = document.getElementById('chk-email').value.trim();
  const customerName = document.getElementById('chk-name').value.trim();
  const shippingAddress = document.getElementById('chk-address').value.trim();

  if (!customerEmail || !customerName || !shippingAddress) {
    return alert('Vui lòng điền đầy đủ Email, Họ tên và Địa chỉ giao hàng!');
  }

  const paymentMethod = document.querySelector('input[name="payment_method"]:checked').value;
  const sub = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const disc = Math.round((sub * discountPercent) / 100);
  const usePts = document.getElementById('chk-use-points')?.checked;
  const ptsDisc = (usePts && currentUser) ? currentUser.loyaltyPoints * 1000 : 0;
  const tax = Math.round(sub * 0.1);
  const total = Math.max(0, sub - disc - ptsDisc + tax + 30000);

  pendingOrderData = {
    items: cart,
    discountCode: document.getElementById('chk-coupon').value.trim(),
    customerEmail,
    customerName,
    shippingAddress,
    usePoints: usePts,
    paymentMethod
  };

  if (paymentMethod !== 'COD') {
    document.getElementById('qr-title').innerText = `Thanh toán qua ${paymentMethod}`;
    document.getElementById('qr-amount').innerText = `Số tiền: ${total.toLocaleString('vi-VN')} đ`;
    document.getElementById('qr-modal').classList.remove('hidden');
    return;
  }

  await executeOrderSubmission(pendingOrderData);
}

async function confirmSandboxPayment() {
  document.getElementById('qr-modal').classList.add('hidden');
  if (pendingOrderData) {
    await executeOrderSubmission(pendingOrderData);
  }
}

function renderOrderSuccessScreen(order, message) {
  const noteEl = document.getElementById('order-success-note');
  const detailsEl = document.getElementById('order-success-details');
  if (!noteEl || !detailsEl) {
    alert(message);
    showSection('orders');
    return;
  }

  noteEl.innerText = message;
  detailsEl.innerHTML = `
    <p><strong>Mã đơn hàng:</strong> ${order.orderId}</p>
    <p><strong>Người nhận:</strong> ${order.customerName} (${order.customerEmail})</p>
    <p><strong>Địa chỉ giao hàng:</strong> ${order.shippingAddress}</p>
    <p><strong>Phương thức thanh toán:</strong> ${order.paymentMethod || 'COD'}</p>
    <p><strong>Trạng thái:</strong> ${order.status}</p>
    <div style="margin:10px 0;">
      <strong>Sản phẩm đã đặt:</strong>
      ${(order.items || []).map(i => `<div>• ${i.name} (${i.variantName}) x ${i.quantity} = ${Number(i.price * i.quantity).toLocaleString('vi-VN')} đ</div>`).join('')}
    </div>
    <p style="font-size:16px;color:var(--shopee-orange);"><strong>Tổng thanh toán: ${Number(order.totalAmount || 0).toLocaleString('vi-VN')} đ</strong></p>
    <p><strong>Điểm thưởng tích lũy:</strong> +${Number(order.earnedPoints || 0)} điểm</p>
  `;
  showSection('order-success');
}

async function executeOrderSubmission(orderPayload) {
  const res = await fetch('/api/orders/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(orderPayload)
  });
  const data = await res.json();
  if (data.success) {
    if (currentUser) {
      currentUser.loyaltyPoints = data.updatedLoyaltyPoints;
      localStorage.setItem('techgear_user', JSON.stringify(currentUser));
      updateUserHeader();
    }
    cart = [];
    discountPercent = 0;
    pendingOrderData = null;
    saveCart();
    renderOrderSuccessScreen(data.order, data.message);
  } else {
    alert(data.message || 'Lỗi đặt hàng!');
  }
}

// 5. ORDER HISTORY & PROFILE (CHỌN ĐỊA CHỈ MẶC ĐỊNH)
async function loadOrders() {
  const container = document.getElementById('orders-container');
  if (!currentUser) {
    container.innerHTML = `<div class="box-panel"><p>Vui lòng <a href="/login">Đăng nhập</a> để xem lịch sử đơn hàng và theo dõi trạng thái vận chuyển.</p></div>`;
    return;
  }

  const res = await fetch(`/api/orders/history/${currentUser.email}`);
  const data = await res.json();
  if (!data.orders || data.orders.length === 0) {
    container.innerHTML = `<div class="box-panel"><p>Bạn chưa có đơn hàng nào.</p></div>`;
    return;
  }

  container.innerHTML = data.orders.map(o => `
    <div class="box-panel" style="margin-bottom: 15px;">
      <div style="display: flex; justify-content: space-between; border-bottom: 1px solid #eee; padding-bottom: 10px;">
        <div><strong>Mã Đơn: ${o.orderId}</strong> | Ngày đặt: ${new Date(o.createdAt).toLocaleString('vi-VN')}</div>
        <div style="color: var(--shopee-orange); font-weight: bold;">Trạng thái: ${o.status}</div>
      </div>
      <div style="margin: 10px 0;">
        ${o.items.map(i => `<p style="font-size: 14px;">• ${i.name} (${i.variantName}) x ${i.quantity} - ${(i.price * i.quantity).toLocaleString('vi-VN')} đ</p>`).join('')}
      </div>
      <div style="font-weight: bold; color: var(--shopee-orange); margin-bottom: 10px;">
        Tổng thanh toán: ${o.totalAmount.toLocaleString('vi-VN')} đ (Tích lũy: +${o.earnedPoints} điểm)
      </div>
      <div style="background: #f9f9f9; padding: 10px; border-radius: 4px; font-size: 13px;">
        <strong>Lịch sử cập nhật trạng thái (Mới nhất ở trên):</strong>
        ${o.statusHistory.map(h => `<div style="margin-top: 4px;">🕒 ${new Date(h.updatedAt).toLocaleString('vi-VN')} - <strong>${h.status}</strong></div>`).join('')}
      </div>
    </div>
  `).join('');
}

function renderProfile() {
  const container = document.getElementById('profile-container');
  if (!container) return;

  if (!currentUser) {
    container.innerHTML = '<p>Vui lòng <a href="/login">Đăng nhập</a> để quản lý thông tin tài khoản.</p>';
    return;
  }

  const addresses = Array.isArray(currentUser.addresses) ? currentUser.addresses : [];

  container.innerHTML = `
    <div style="margin-bottom: 20px;">
      <p style="margin-bottom: 8px;"><strong>Điểm thưởng hiện tại:</strong> <span style="color: var(--shopee-orange); font-weight: bold;">${currentUser.loyaltyPoints || 0} điểm</span></p>

      <form onsubmit="saveProfileChanges(event)" style="display: flex; flex-direction: column; gap: 12px; margin-top: 15px;">
        <div style="display: flex; align-items: center; gap: 15px;">
          <label style="width: 120px; font-weight: bold; font-size: 14px;">Họ và tên:</label>
          <input type="text" id="prof-name" value="${currentUser.fullName || currentUser.name || ''}" style="flex: 1; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" required>
        </div>

        <div style="display: flex; align-items: center; gap: 15px;">
          <label style="width: 120px; font-weight: bold; font-size: 14px;">Email:</label>
          <span style="flex: 1; color: #555; font-size: 14px;">${currentUser.email || ''} (Không thể đổi)</span>
        </div>

        <div style="display: flex; align-items: center; gap: 15px;">
          <label style="width: 120px; font-weight: bold; font-size: 14px;">Số điện thoại:</label>
          <input type="text" id="prof-phone" value="${currentUser.phone || ''}" placeholder="Chưa cập nhật" style="flex: 1; padding: 8px; border: 1px solid #ddd; border-radius: 4px;">
        </div>

        <div style="display: flex; align-items: center; gap: 15px;">
          <label style="width: 120px; font-weight: bold; font-size: 14px;">Giới tính:</label>
          <div style="display: flex; gap: 20px; font-size: 14px;">
            <label><input type="radio" name="prof-gender" value="Nam" ${currentUser.gender === 'Nam' ? 'checked' : ''}> Nam</label>
            <label><input type="radio" name="prof-gender" value="Nữ" ${currentUser.gender === 'Nữ' ? 'checked' : ''}> Nữ</label>
            <label><input type="radio" name="prof-gender" value="Khác" ${currentUser.gender === 'Khác' ? 'checked' : ''}> Khác</label>
          </div>
        </div>

        <div style="display: flex; align-items: center; gap: 15px;">
          <label style="width: 120px; font-weight: bold; font-size: 14px;">Ngày sinh:</label>
          <input type="date" id="prof-dob" value="${currentUser.dob || ''}" style="padding: 6px 12px; border: 1px solid #ddd; border-radius: 4px;">
        </div>

        <div style="margin-top: 5px;">
          <button type="submit" class="btn-primary" style="padding: 8px 20px;">Lưu Thay Đổi</button>
        </div>
      </form>
    </div>

    <h4 style="margin-bottom: 10px; border-top: 1px solid #eee; padding-top: 15px;">📍 Sổ Địa Chỉ Giao Hàng (Quản lý nhiều địa chỉ)</h4>
    ${addresses.map((a, idx) => {
      const isDef = a.isDefault || (!addresses.some(x => x.isDefault) && idx === 0);
      return `
        <div style="background: #f9f9f9; padding: 12px; border: 1px solid ${isDef ? '#ee4d2d' : '#ddd'}; border-radius: 4px; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; gap: 12px;">
          <div>
            <strong>${a.recipient || currentUser.fullName || ''}</strong> - ${a.phone || currentUser.phone || ''}
            ${isDef ? '<span style="color: #ee4d2d; font-weight: bold;"> [Mặc định]</span>' : ''}
            <p style="font-size: 13px; margin-top: 3px; color: #333;">${a.address}</p>
          </div>
          <div>
            ${isDef
              ? '<span style="font-size: 12px; color: #16a34a; font-weight: 600;">✓ Đang dùng mặc định</span>'
              : `<button type="button" onclick="setDefaultAddress('${a._id}')" style="padding: 6px 12px; font-size: 12px; border: 1px solid #ee4d2d; background: #fff; color: #ee4d2d; border-radius: 4px; cursor: pointer; font-weight: 600;">Đặt làm mặc định</button>`
            }
          </div>
        </div>
      `;
    }).join('')}

    <div style="display: flex; gap: 8px; margin-top: 10px; margin-bottom: 20px;">
      <input type="text" id="new-addr-text" placeholder="Thêm địa chỉ giao hàng mới..." style="flex: 1; padding: 8px; border: 1px solid #ddd;">
      <button class="btn-primary" onclick="addNewAddress()">+ Thêm Địa Chỉ</button>
    </div>

    <div style="border-top: 1px solid #eee; padding-top: 15px; display: flex; justify-content: space-between; align-items: center;">
      <div>
        <h4 style="margin: 0 0 4px 0;">🔑 Đổi Mật Khẩu</h4>
        <p style="margin: 0; font-size: 13px; color: #666;">Xác thực qua email để đảm bảo an toàn</p>
      </div>
      <button type="button" class="btn-primary" onclick="openChangePasswordModal()" style="background: white; color: #ee4d2d; border: 1px solid #ee4d2d;">Đổi Mật Khẩu</button>
    </div>
  `;
}

async function setDefaultAddress(addressId) {
  if (!currentUser || !addressId) return;
  const res = await fetch('/api/auth/set-default-address', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: currentUser.email, addressId })
  });
  const data = await res.json();
  if (data.success) {
    currentUser = data.user;
    localStorage.setItem('techgear_user', JSON.stringify(currentUser));
    renderProfile();
  } else {
    alert(data.message || 'Không thể đặt địa chỉ mặc định!');
  }
}

async function saveProfileChanges(event) {
  event.preventDefault();

  const fullName = document.getElementById('prof-name').value.trim();
  const phone = document.getElementById('prof-phone').value.trim();
  const genderEl = document.querySelector('input[name="prof-gender"]:checked');
  const gender = genderEl ? genderEl.value : '';
  const dob = document.getElementById('prof-dob').value;

  const token = localStorage.getItem('techgear_token') || '';
  const updatedData = {
    fullName,
    phone,
    gender,
    dob,
    email: currentUser?.email || ''
  };

  try {
    const res = await fetch('/api/user/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(updatedData)
    });
    const data = await res.json();

    if (res.ok && data.success) {
      alert(data.message || 'Cập nhật hồ sơ thành công!');
      if (currentUser) {
        Object.assign(currentUser, data.user || updatedData);
        localStorage.setItem('techgear_user', JSON.stringify(currentUser));
        updateUserHeader();
      }
      renderProfile();
    } else {
      alert(data.message || 'Cập nhật thất bại!');
    }
  } catch (err) {
    console.error(err);
    alert('Đã có lỗi xảy ra khi kết nối server.');
  }
}

function openChangePasswordModal() {
  if (!currentUser || !currentUser.email) {
    alert('Vui lòng đăng nhập để đổi mật khẩu!');
    return;
  }

  verifiedProfileResetCode = '';
  const descEl = document.getElementById('verify-target-desc');
  if (descEl) {
    descEl.innerHTML = `Nhấn gửi mã để nhận mã xác thực 6 chữ số về email <strong>${currentUser.email}</strong>.`;
  }

  const statusEl = document.getElementById('verify-status-msg');
  if (statusEl) statusEl.textContent = '';

  document.getElementById('password-modal-overlay').style.display = 'flex';
  document.getElementById('step-verify-email').style.display = 'block';
  document.getElementById('step-new-password').style.display = 'none';
  document.getElementById('input-verify-code').value = '';
}

function closePasswordModal() {
  document.getElementById('password-modal-overlay').style.display = 'none';
  verifiedProfileResetCode = '';
}

async function sendVerificationCode() {
  if (!currentUser || !currentUser.email) {
    alert('Không tìm thấy email của tài khoản!');
    return;
  }

  const statusEl = document.getElementById('verify-status-msg');
  if (statusEl) {
    statusEl.style.color = '#555';
    statusEl.textContent = 'Đang gửi mã xác thực tới Gmail...';
  }

  try {
    const res = await fetch('/api/user/send-verification-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: currentUser.email.trim().toLowerCase() })
    });
    const data = await res.json();

    if (res.ok && data.success) {
      if (statusEl) {
        statusEl.style.color = '#16a34a';
        statusEl.textContent = data.message;
      }
    } else {
      if (statusEl) {
        statusEl.style.color = '#dc2626';
        statusEl.textContent = data.message || 'Gửi mã thất bại.';
      }
    }
  } catch (err) {
    console.error(err);
    if (statusEl) {
      statusEl.style.color = '#dc2626';
      statusEl.textContent = 'Lỗi kết nối tới máy chủ.';
    }
  }
}

async function verifyCode() {
  const code = document.getElementById('input-verify-code').value.trim();
  if (!code) {
    alert('Vui lòng nhập mã xác thực!');
    return;
  }

  try {
    const res = await fetch('/api/user/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: currentUser.email.trim().toLowerCase(),
        code
      })
    });
    const data = await res.json();

    if (res.ok && data.success) {
      verifiedProfileResetCode = code;
      alert('Xác thực email thành công!');
      document.getElementById('step-verify-email').style.display = 'none';
      document.getElementById('step-new-password').style.display = 'block';
    } else {
      alert(data.message || 'Mã xác thực không chính xác!');
    }
  } catch (err) {
    console.error(err);
    alert('Lỗi kết nối tới máy chủ khi xác thực mã.');
  }
}

async function submitNewPassword(event) {
  event.preventDefault();
  const newPassword = document.getElementById('new-pass').value;
  const confirmPassword = document.getElementById('confirm-pass').value;

  if (!verifiedProfileResetCode) {
    alert('Vui lòng xác thực mã email trước!');
    return;
  }
  if (!newPassword) {
    alert('Vui lòng nhập mật khẩu mới!');
    return;
  }
  if (newPassword !== confirmPassword) {
    alert('Mật khẩu mới và xác nhận mật khẩu không khớp!');
    return;
  }

  try {
    const res = await fetch('/api/user/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: currentUser.email.trim().toLowerCase(),
        code: verifiedProfileResetCode,
        newPassword
      })
    });
    const data = await res.json();

    if (res.ok && data.success) {
      alert(data.message || 'Đổi mật khẩu thành công!');
      const oldPassEl = document.getElementById('old-pass');
      if (oldPassEl) oldPassEl.value = '';
      document.getElementById('new-pass').value = '';
      document.getElementById('confirm-pass').value = '';
      closePasswordModal();
    } else {
      alert(data.message || 'Đổi mật khẩu thất bại!');
    }
  } catch (err) {
    console.error(err);
    alert('Lỗi kết nối server.');
  }
}

async function addNewAddress() {
  const address = document.getElementById('new-addr-text').value.trim();
  if (!address) return alert('Nhập địa chỉ mới!');
  const res = await fetch('/api/auth/add-address', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: currentUser.email, recipient: currentUser.fullName, phone: currentUser.phone || '0909888777', address })
  });
  const data = await res.json();
  if (data.success) {
    currentUser = data.user;
    localStorage.setItem('techgear_user', JSON.stringify(currentUser));
    renderProfile();
    alert('Đã thêm địa chỉ mới!');
  }
}

function openLogoutModal(event) {
  if (event) event.preventDefault();
  const modal = document.getElementById('logoutModal');
  if (modal) modal.style.display = 'flex';
}

function closeLogoutModal() {
  const modal = document.getElementById('logoutModal');
  if (modal) modal.style.display = 'none';
}

function confirmLogout() {
  localStorage.removeItem('techgear_user');
  localStorage.removeItem('techgear_token');
  currentUser = null;
  closeLogoutModal();
  updateUserHeader();
  showSection('home');
}

function logoutUser() {
  openLogoutModal();
}