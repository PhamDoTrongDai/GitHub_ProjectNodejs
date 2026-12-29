const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const mongoose = require('mongoose');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { OAuth2Client } = require('google-auth-library');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));
app.use(express.static(path.join(__dirname, '../public')));

const JWT_SECRET = process.env.JWT_SECRET || 'tdtu_secret_key_2026';
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/techgear_db';

mongoose.connect(MONGO_URI)
  .then(() => console.log('✅ Đã kết nối MongoDB thành công!'))
  .catch(err => console.error('❌ Lỗi kết nối MongoDB:', err.message));

const mailTransporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: Number(process.env.SMTP_PORT || 587),
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

async function sendOrderConfirmationEmail(order, autoCreatedMsg = '') {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS || !order.customerEmail) return false;
  if (order.customerEmail.endsWith('@facebook.com')) return false;

  const itemsHtml = (order.items || []).map(item => `
    <tr>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;">${item.name} (${item.variantName || 'Tiêu chuẩn'})</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center;">${item.quantity}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;">${Number(item.price * item.quantity).toLocaleString('vi-VN')} đ</td>
    </tr>
  `).join('');

  await mailTransporter.sendMail({
    from: `"TechGear PC" <${process.env.SMTP_USER}>`,
    to: order.customerEmail,
    subject: `Xác nhận đơn hàng ${order.orderId} - TechGear PC`,
    html: `
      <div style="font-family:Arial,sans-serif;line-height:1.6;color:#222;">
        <h2 style="color:#ee4d2d;">Đặt hàng thành công - Mã đơn: ${order.orderId}</h2>
        <p>Xin chào <strong>${order.customerName}</strong>,</p>
        <p>Cảm ơn bạn đã đặt mua máy tính & linh kiện tại <strong>TechGear PC</strong>.</p>
        ${autoCreatedMsg ? `<p style="background:#fff8e1;padding:8px 12px;border-left:3px solid #f59e0b;">${autoCreatedMsg}</p>` : ''}
        <p><strong>Địa chỉ giao hàng:</strong> ${order.shippingAddress}</p>
        <p><strong>Trạng thái hiện tại:</strong> ${order.status}</p>
        <table style="width:100%;border-collapse:collapse;margin:12px 0;">
          <thead>
            <tr style="background:#f5f5f5;">
              <th style="padding:6px 8px;text-align:left;">Sản phẩm</th>
              <th style="padding:6px 8px;text-align:center;">SL</th>
              <th style="padding:6px 8px;text-align:right;">Thành tiền</th>
            </tr>
          </thead>
          <tbody>${itemsHtml}</tbody>
        </table>
        <p>Tạm tính: <strong>${Number(order.subtotal || 0).toLocaleString('vi-VN')} đ</strong></p>
        <p>Giảm giá / Điểm: <strong>-${Number(order.discountAmount || 0).toLocaleString('vi-VN')} đ</strong></p>
        <p>Thuế VAT (10%): <strong>${Number(order.tax || 0).toLocaleString('vi-VN')} đ</strong></p>
        <p>Phí vận chuyển: <strong>${Number(order.shippingFee || 0).toLocaleString('vi-VN')} đ</strong></p>
        <p style="font-size:16px;color:#ee4d2d;"><strong>Tổng thanh toán: ${Number(order.totalAmount || 0).toLocaleString('vi-VN')} đ</strong></p>
        <p>Điểm thưởng tích lũy: <strong>+${Number(order.earnedPoints || 0)} điểm</strong></p>
      </div>
    `
  });
  return true;
}

// 1. SCHEMAS & MODELS
const mediaSchema = new mongoose.Schema({
  fileName: { type: String, required: true },
  dataUrl: { type: String, required: true },
  uploadedAt: { type: Date, default: Date.now }
});
const Media = mongoose.model('Media', mediaSchema);

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  fullName: { type: String, required: true },
  password: { type: String, required: true },
  phone: { type: String, default: '' },
  gender: { type: String, default: '' },
  dob: { type: String, default: '' },
  role: { type: String, default: 'customer' },
  loyaltyPoints: { type: Number, default: 0 },
  isBanned: { type: Boolean, default: false },
  addresses: [{
    recipient: String,
    phone: String,
    address: String,
    isDefault: { type: Boolean, default: false }
  }]
});
const User = mongoose.model('User', userSchema);

const productSchema = new mongoose.Schema({
  name: String,
  brand: String,
  category: String,
  tags: [String],
  price: Number,
  shortDesc: String,
  images: [String],
  isNewProduct: Boolean,
  isBestSeller: Boolean,
  optionGroups: [{
    name: String,
    values: [String]
  }],
  variants: [{
    name: String,
    price: Number,
    stock: Number,
    image: { type: String, default: '' }
  }],
  reviews: [{
    user: String,
    rating: Number,
    comment: String,
    adminReply: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
  }]
});
const Product = mongoose.model('Product', productSchema);

const discountSchema = new mongoose.Schema({
  code: { type: String, unique: true, uppercase: true, minlength: 5, maxlength: 5 },
  discountPercent: Number,
  maxUses: { type: Number, max: 10, default: 10 },
  usedCount: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  appliedOrders: [String]
});
const Discount = mongoose.model('Discount', discountSchema);

const orderSchema = new mongoose.Schema({
  orderId: String,
  customerEmail: String,
  customerName: String,
  shippingAddress: String,
  paymentMethod: { type: String, default: 'COD' },
  items: Array,
  subtotal: Number,
  discountCode: String,
  discountAmount: Number,
  tax: Number,
  shippingFee: Number,
  totalAmount: Number,
  earnedPoints: Number,
  status: { type: String, default: 'Pending' },
  statusHistory: [{
    status: String,
    updatedAt: { type: Date, default: Date.now }
  }],
  createdAt: { type: Date, default: Date.now }
});
const Order = mongoose.model('Order', orderSchema);

// 2. KHỞI TẠO DỮ LIỆU MẪU
function createSvgPlaceholder(title, bgColor) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="400" viewBox="0 0 500 400">
    <rect width="500" height="400" fill="${bgColor}"/>
    <rect x="20" y="20" width="460" height="360" rx="12" fill="none" stroke="rgba(255,255,255,0.3)" stroke-width="3"/>
    <text x="50%" y="48%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="24" font-weight="bold">${title}</text>
    <text x="50%" y="58%" dominant-baseline="middle" text-anchor="middle" fill="#ffeb3b" font-family="Arial, sans-serif" font-size="14">TechGear PC Official Component</text>
  </svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

async function seedDatabase() {
  try {
    const productCount = await Product.countDocuments();
    if (productCount === 0) {
      const imgLaptop = createSvgPlaceholder('ASUS ROG STRIX G16', '#1e293b');
      const imgVga = createSvgPlaceholder('NVIDIA RTX 4070 Ti', '#065f46');
      const imgCpu = createSvgPlaceholder('INTEL CORE i9-14900K', '#1e40af');
      const imgSsd = createSvgPlaceholder('SAMSUNG 990 PRO SSD', '#312e81');
      const imgMonitor = createSvgPlaceholder('ASUS TUF 2K 165Hz', '#374151');
      const imgRam = createSvgPlaceholder('CORSAIR DDR5 32GB', '#7f1d1d');
      const imgMouse = createSvgPlaceholder('LOGITECH G PRO X', '#4c1d95');

      const sampleProducts = [
        {
          name: "Laptop Gaming ASUS ROG Strix G16 (2025)",
          brand: "ASUS",
          category: "Laptops",
          tags: ["gaming", "laptop"],
          price: 35990000,
          isNewProduct: true,
          isBestSeller: true,
          shortDesc: "Laptop Gaming hiệu năng đỉnh cao trang bị vi xử lý Intel Core i7 Gen 14.\nCard đồ họa rời NVIDIA GeForce RTX 4060 8GB GDDR6 mạnh mẽ.\nMàn hình 16 inch FHD+ tần số quét 165Hz chuẩn màu 100% sRGB.\nHệ thống tản nhiệt 3 quạt thông minh với keo tản nhiệt kim loại lỏng.\nBàn phím Per-Key RGB cá tính cùng viên pin dung lượng lớn 90Wh.",
          images: [imgLaptop, imgLaptop, imgLaptop],
          variants: [
            { name: "RAM 16GB / SSD 512GB", price: 35990000, stock: 15 },
            { name: "RAM 32GB / SSD 1TB", price: 39990000, stock: 8 }
          ],
          reviews: [{ user: "Minh Tuấn", rating: 5, comment: "Máy chạy cực mát, chiến game mượt mà!" }]
        },
        {
          name: "Card Màn Hình NVIDIA GeForce RTX 4070 Ti SUPER",
          brand: "NVIDIA",
          category: "VGA",
          tags: ["vga", "gpu"],
          price: 24500000,
          isNewProduct: true,
          isBestSeller: true,
          shortDesc: "Kiến trúc NVIDIA Ada Lovelace mang lại bước nhảy vọt về hiệu năng.\nTrang bị bộ nhớ 16GB GDDR6X tốc độ cao băng thông 256-bit.\nHỗ trợ công nghệ DLSS 3.5 và Ray Tracing thế hệ thứ 3 chân thực.\nThiết kế 3 quạt tản nhiệt hầm hố tối ưu luồng khí làm mát.\nTương thích hoàn hảo cho nhu cầu gaming 4K và render đồ họa 3D.",
          images: [imgVga, imgVga, imgVga],
          variants: [
            { name: "Bản Tiêu Chuẩn (OC Edition)", price: 24500000, stock: 10 },
            { name: "Bản Trắng (White Limited)", price: 25800000, stock: 4 }
          ],
          reviews: []
        },
        {
          name: "CPU Intel Core i9-14900K (24 Nhân / 32 Luồng)",
          brand: "Intel",
          category: "CPU",
          tags: ["cpu", "intel"],
          price: 15490000,
          isNewProduct: true,
          isBestSeller: false,
          shortDesc: "Bộ vi xử lý hàng đầu dành cho máy tính để bàn cao cấp.\nXung nhịp Boost tối đa lên đến 6.0 GHz với công nghệ Thermal Velocity.\nGồm 8 nhân hiệu năng cao P-core và 16 nhân tiết kiệm điện E-core.\nHỗ trợ cả bộ nhớ RAM DDR5 tốc độ cao và DDR4 linh hoạt.\nLựa chọn số 1 cho streamer, nhà sáng tạo nội dung và game thủ.",
          images: [imgCpu, imgCpu, imgCpu],
          variants: [
            { name: "Bản Box Chính Hãng", price: 15490000, stock: 20 },
            { name: "Bản Tray (Không hộp)", price: 14600000, stock: 12 }
          ],
          reviews: []
        },
        {
          name: "Ổ Cứng SSD Samsung 990 PRO PCIe 4.0 NVMe M.2",
          brand: "Samsung",
          category: "Storage",
          tags: ["ssd", "nvme"],
          price: 3290000,
          isNewProduct: false,
          isBestSeller: true,
          shortDesc: "Tốc độ đọc tuần tự siêu nhanh lên đến 7,450 MB/s.\nTốc độ ghi đạt 6,900 MB/s rút ngắn tối đa thời gian tải game.\nTrang bị bộ điều khiển Samsung in-house phủ niken chống quá nhiệt.\nPhần mềm Samsung Magician giúp theo dõi sức khỏe ổ cứng dễ dàng.\nĐộ bền bỉ cao kèm chế độ bảo hành chính hãng lên tới 5 năm.",
          images: [imgSsd, imgSsd, imgSsd],
          variants: [
            { name: "Dung lượng 1TB", price: 3290000, stock: 30 },
            { name: "Dung lượng 2TB", price: 5490000, stock: 18 }
          ],
          reviews: []
        },
        {
          name: "Màn Hình Gaming ASUS TUF VG27AQ 27 inch 2K 165Hz",
          brand: "ASUS",
          category: "Monitors",
          tags: ["monitor", "2k"],
          price: 6890000,
          isNewProduct: false,
          isBestSeller: true,
          shortDesc: "Tấm nền Fast IPS độ phân giải WQHD (2560 x 1440) sắc nét.\nThời gian phản hồi siêu tốc 1ms (MPRT) loại bỏ bóng mờ chuyển động.\nHỗ trợ công nghệ NVIDIA G-SYNC Compatible chống xé hình.\nCông nghệ ELMB Sync kết hợp đồng thời chống nhòe và đồng bộ khung hình.\nChân đế thiết kế công thái học xoay dọc, nâng hạ linh hoạt.",
          images: [imgMonitor, imgMonitor, imgMonitor],
          variants: [
            { name: "27 inch 2K 165Hz", price: 6890000, stock: 14 },
            { name: "27 inch 2K 240Hz", price: 8990000, stock: 6 }
          ],
          reviews: []
        },
        {
          name: "RAM Corsair Vengeance RGB 32GB (2x16GB) DDR5 6000MHz",
          brand: "Corsair",
          category: "RAM",
          tags: ["ram", "ddr5"],
          price: 3450000,
          isNewProduct: true,
          isBestSeller: false,
          shortDesc: "Hiệu năng DDR5 thế hệ mới tối ưu cho bo mạch chủ Intel & AMD.\nHệ thống đèn LED RGB 10 vùng siêu sáng điều khiển qua phần mềm iCUE.\nTản nhiệt nhôm nguyên khối giúp duy trì nhiệt độ ổn định khi ép xung.\nHỗ trợ cấu hình Intel XMP 3.0 thiết lập tốc độ chỉ với một cú nhấp chuột.\nThiết kế hiện đại nâng tầm thẩm mỹ cho mọi dàn PC Gaming.",
          images: [imgRam, imgRam, imgRam],
          variants: [
            { name: "Màu Đen (Black)", price: 3450000, stock: 25 },
            { name: "Màu Trắng (White)", price: 3650000, stock: 12 }
          ],
          reviews: []
        },
        {
          name: "Bàn Phím Cơ Gaming Logitech G Pro X RGB",
          brand: "Logitech",
          category: "Peripherals",
          tags: ["keyboard", "peripherals"],
          price: 2990000,
          isNewProduct: true,
          isBestSeller: true,
          shortDesc: "Thiết kế Tenkeyless nhỏ gọn tối ưu không gian bàn làm việc cho game thủ.\nTrang bị switch cơ học cao cấp có thể tháo rời và thay thế dễ dàng.\nHệ thống đèn LED RGB LIGHTSYNC rực rỡ tùy chỉnh qua phần mềm G HUB.\nCáp USB có thể tháo rời tiện lợi khi mang đi thi đấu hoặc di chuyển.\nĐộ bền bỉ cao với khung nhôm chắc chắn và chân đế chống trượt hiệu quả.",
          images: [imgMouse, imgMouse, imgMouse],
          variants: [
            { name: "Switch Clicky (Xanh)", price: 2990000, stock: 20 },
            { name: "Switch Linear (Đỏ)", price: 2990000, stock: 15 }
          ],
          reviews: []
        }
      ];
      await Product.insertMany(sampleProducts);
      console.log('📦 Đã khởi tạo dữ liệu mẫu sạch sẽ!');
    }

    const discountCount = await Discount.countDocuments();
    if (discountCount === 0) {
      await Discount.create({ code: 'PC10K', discountPercent: 10, maxUses: 10, usedCount: 0 });
      await Discount.create({ code: 'TDTU2', discountPercent: 15, maxUses: 10, usedCount: 0 });
    }
  } catch (err) {
    console.log('Seed info:', err.message);
  }
}
mongoose.connection.once('open', seedDatabase);

// 3. ROUTES ĐIỀU HƯỚNG TRANG HTML
app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/login.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/admin.html'));
});

// 4. API XÁC THỰC & NGƯỜI DÙNG
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '920601241814-0vtta64lc9sinlbnm53qs8n8qbl7q414.apps.googleusercontent.com';
const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);

app.post('/api/auth/google', async (req, res) => {
  try {
    const { credential } = req.body;
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: GOOGLE_CLIENT_ID
    });
    const payload = ticket.getPayload();
    const { email, name } = payload;

    let user = await User.findOne({ email });
    if (!user) {
      const hashedPassword = await bcrypt.hash('google_oauth_' + Date.now(), 10);
      user = await User.create({
        email,
        fullName: name,
        password: hashedPassword,
        addresses: [{ recipient: name, phone: '0909000111', address: 'Chưa cập nhật địa chỉ', isDefault: true }]
      });
    }
    if (user.isBanned) return res.json({ success: false, message: 'Tài khoản đã bị khóa!' });

    const token = jwt.sign({ id: user._id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ success: true, message: `Đăng nhập Google thành công (${email})!`, token, user });
  } catch (err) {
    res.status(401).json({ success: false, message: 'Xác thực Google thất bại: ' + err.message });
  }
});

const FACEBOOK_APP_ID = process.env.FACEBOOK_APP_ID || '968369666096102';
const FACEBOOK_APP_SECRET = process.env.FACEBOOK_APP_SECRET;
const FACEBOOK_CALLBACK_URL = process.env.FACEBOOK_CALLBACK_URL || 'http://localhost:3000/api/auth/facebook/callback';

app.get('/api/auth/facebook', (req, res) => {
  if (!FACEBOOK_APP_ID || !FACEBOOK_APP_SECRET) {
    return res.status(500).send('Thiếu FACEBOOK_APP_ID hoặc FACEBOOK_APP_SECRET trong file .env');
  }

  const authUrl = new URL('https://www.facebook.com/v21.0/dialog/oauth');
  authUrl.searchParams.set('client_id', FACEBOOK_APP_ID);
  authUrl.searchParams.set('redirect_uri', FACEBOOK_CALLBACK_URL);
  authUrl.searchParams.set('scope', 'public_profile');
  authUrl.searchParams.set('response_type', 'code');

  res.redirect(authUrl.toString());
});

app.get('/api/auth/facebook/callback', async (req, res) => {
  try {
    const { code, error, error_description } = req.query;

    if (error) {
      return res.redirect(
        `/login?fb_error=${encodeURIComponent(error_description || 'Bạn đã hủy đăng nhập Facebook')}`
      );
    }
    if (!code) {
      return res.redirect('/login?fb_error=Thiếu%20mã%20xác%20thực%20code%20từ%20Facebook');
    }
    if (!FACEBOOK_APP_SECRET) {
      return res.status(500).send('Thiếu FACEBOOK_APP_SECRET trong file .env');
    }

    const tokenUrl = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
    tokenUrl.searchParams.set('client_id', FACEBOOK_APP_ID);
    tokenUrl.searchParams.set('client_secret', FACEBOOK_APP_SECRET);
    tokenUrl.searchParams.set('redirect_uri', FACEBOOK_CALLBACK_URL);
    tokenUrl.searchParams.set('code', code);

    const tokenRes = await fetch(tokenUrl.toString());
    const tokenData = await tokenRes.json();

    if (!tokenRes.ok || !tokenData.access_token) {
      return res.redirect('/login?fb_error=Không%20lấy%20được%20access_token%20từ%20Facebook');
    }

    const fbRes = await fetch(
      `https://graph.facebook.com/me?fields=id,name,email&access_token=${encodeURIComponent(tokenData.access_token)}`
    );
    const fbData = await fbRes.json();

    if (!fbRes.ok || fbData.error || !fbData.id) {
      return res.redirect('/login?fb_error=Không%20lấy%20được%20thông%20tin%20tài%20khoản%20Facebook');
    }

    const email = fbData.email || `${fbData.id}@facebook.com`;
    const fullName = fbData.name || `Facebook User ${fbData.id}`;

    let user = await User.findOne({ email });
    if (!user) {
      const hashedPassword = await bcrypt.hash('fb_oauth_' + Date.now(), 10);
      user = await User.create({
        email,
        fullName,
        password: hashedPassword,
        addresses: [{
          recipient: fullName,
          phone: '0909000111',
          address: 'Chưa cập nhật địa chỉ',
          isDefault: true
        }]
      });
    }

    if (user.isBanned) {
      return res.redirect('/login?fb_error=Tài%20khoản%20của%20bạn%20đã%20bị%20khóa!');
    }

    const token = jwt.sign({ id: user._id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });

    const safeUser = {
      _id: user._id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      loyaltyPoints: user.loyaltyPoints,
      addresses: user.addresses
    };

    const userJson = JSON.stringify(safeUser).replace(/</g, '\\u003c');
    const tokenJson = JSON.stringify(token).replace(/</g, '\\u003c');
    const messageJson = JSON.stringify(`Đăng nhập Facebook thành công (${fullName})!`).replace(/</g, '\\u003c');

    res.send(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Đang đăng nhập Facebook...</title>
</head>
<body>
  <script>
    localStorage.setItem('techgear_user', JSON.stringify(${userJson}));
    localStorage.setItem('techgear_token', ${tokenJson});
    alert(${messageJson});
    window.location.href = '/';
  </script>
</body>
</html>`);
  } catch (err) {
    console.error('Lỗi callback Facebook:', err);
    res.redirect('/login?fb_error=Lỗi%20máy%20chủ%20khi%20xác%20thực%20Facebook');
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, fullName, shippingAddress, password } = req.body;
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) return res.json({ success: false, message: 'Email đã tồn tại trong hệ thống!' });

    const hashedPassword = await bcrypt.hash(password || '123456', 10);
    const newUser = await User.create({
      email: normalizedEmail,
      fullName: String(fullName || '').trim(),
      password: hashedPassword,
      addresses: [{ recipient: String(fullName || '').trim(), phone: '0909123456', address: String(shippingAddress || '').trim(), isDefault: true }]
    });

    res.json({ success: true, message: 'Đăng ký tài khoản thành công!', user: newUser });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: String(email || '').trim().toLowerCase() });
    if (!user) return res.json({ success: false, message: 'Tài khoản không tồn tại!' });
    if (user.isBanned) return res.json({ success: false, message: 'Tài khoản của bạn đã bị khóa bởi Admin!' });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.json({ success: false, message: 'Mật khẩu không chính xác!' });

    const token = jwt.sign({ id: user._id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ success: true, token, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/auth/add-address', async (req, res) => {
  try {
    const { email, recipient, phone, address } = req.body;
    const user = await User.findOne({ email: String(email || '').trim().toLowerCase() });
    if (!user) return res.json({ success: false, message: 'Không tìm thấy người dùng' });
    user.addresses.push({ recipient, phone: phone || '0909888777', address, isDefault: user.addresses.length === 0 });
    await user.save();
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/auth/set-default-address', async (req, res) => {
  try {
    const { email, addressId } = req.body;
    const user = await User.findOne({ email: String(email || '').trim().toLowerCase() });
    if (!user) return res.json({ success: false, message: 'Không tìm thấy người dùng' });

    user.addresses.forEach(addr => {
      addr.isDefault = addr._id.toString() === String(addressId);
    });
    await user.save();

    res.json({ success: true, user, message: 'Đã cập nhật địa chỉ mặc định!' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 5. API SẢN PHẨM, TÌM KIẾM, LỌC, SẮP XẾP & PHÂN TRANG
app.get('/api/products', async (req, res) => {
  try {
    const { search, category, brand, minPrice, maxPrice, sort, page = 1, limit = 8 } = req.query;
    const query = {};

    if (search && String(search).trim()) {
      const regex = new RegExp(String(search).trim(), 'i');
      query.$or = [
        { name: regex },
        { brand: regex },
        { category: regex },
        { tags: regex },
        { shortDesc: regex }
      ];
    }
    if (category) query.category = category;
    if (brand) query.brand = brand;
    if (minPrice || maxPrice) {
      query.price = {};
      if (minPrice) query.price.$gte = Number(minPrice);
      if (maxPrice) query.price.$lte = Number(maxPrice);
    }

    let sortOption = { _id: -1 };
    if (sort === 'name_asc') sortOption = { name: 1 };
    else if (sort === 'name_desc') sortOption = { name: -1 };
    else if (sort === 'price_asc') sortOption = { price: 1 };
    else if (sort === 'price_desc') sortOption = { price: -1 };

    const totalProducts = await Product.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(totalProducts / Number(limit)));
    const products = await Product.find(query)
      .sort(sortOption)
      .skip((Number(page) - 1) * Number(limit))
      .limit(Number(limit));

    res.json({
      success: true,
      products,
      currentPage: Number(page),
      totalPages,
      totalProducts
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/products/:id', async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.json({ success: false, message: 'Không tìm thấy sản phẩm' });
    res.json({ success: true, product });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/products/:id/reviews', async (req, res) => {
  try {
    const { user, rating, comment } = req.body;
    const product = await Product.findById(req.params.id);
    if (!product) return res.json({ success: false, message: 'Không tìm thấy sản phẩm' });

    const newReview = {
      user: user || 'Khách',
      rating: Number(rating) || 0,
      comment,
      createdAt: new Date()
    };
    product.reviews.unshift(newReview);
    await product.save();

    const savedReview = product.reviews[0];
    const wsPayload = JSON.stringify({
      type: 'NEW_REVIEW',
      productId: String(product._id),
      review: savedReview
    });

    wss.clients.forEach((client) => {
      if (client.readyState === client.OPEN) {
        client.send(wsPayload);
      }
    });

    res.json({ success: true, review: savedReview });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 6. API GIỎ HÀNG, VOUCHER, ĐƠN HÀNG & ĐIỂM THƯỞNG
app.post('/api/orders/validate-discount', async (req, res) => {
  try {
    const { code } = req.body;
    const discount = await Discount.findOne({ code: String(code || '').trim().toUpperCase() });
    if (!discount) return res.json({ success: false, message: 'Mã giảm giá không tồn tại!' });
    if (discount.usedCount >= discount.maxUses) {
      return res.json({ success: false, message: `Mã giảm giá đã hết lượt sử dụng (Tối đa ${discount.maxUses} lần)!` });
    }

    res.json({
      success: true,
      discountPercent: discount.discountPercent,
      message: `Áp dụng thành công mã ${discount.code} (-${discount.discountPercent}%)!`
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/orders/checkout', async (req, res) => {
  try {
    const { items, discountCode, customerEmail, customerName, shippingAddress, usePoints, paymentMethod } = req.body;
    const normalizedEmail = String(customerEmail || '').trim().toLowerCase();

    if (!normalizedEmail) {
      return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập trước khi đặt hàng!' });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(401).json({ success: false, message: 'Tài khoản không tồn tại. Vui lòng đăng ký hoặc đăng nhập để đặt hàng!' });
    }
    if (user.isBanned) {
      return res.status(403).json({ success: false, message: 'Tài khoản của bạn đã bị khóa!' });
    }

    const autoCreatedMsg = '';

    const subtotal = (items || []).reduce((sum, item) => sum + Number(item.price) * Number(item.quantity), 0);
    let discountAmount = 0;
    const orderId = 'ORD-' + Math.floor(100000 + Math.random() * 900000);

    if (discountCode) {
      const discount = await Discount.findOne({ code: String(discountCode).trim().toUpperCase() });
      if (discount && discount.usedCount < discount.maxUses) {
        discountAmount = Math.round((subtotal * discount.discountPercent) / 100);
        discount.usedCount += 1;
        discount.appliedOrders.push(orderId);
        await discount.save();
      }
    }

    let pointsDiscount = 0;
    if (usePoints && user.loyaltyPoints > 0) {
      pointsDiscount = user.loyaltyPoints * 1000;
      user.loyaltyPoints = 0;
    }

    const tax = Math.round(subtotal * 0.1);
    const shippingFee = subtotal > 0 ? 30000 : 0;
    const totalAmount = Math.max(0, subtotal - discountAmount - pointsDiscount + tax + shippingFee);
    const earnedPoints = Math.floor((totalAmount * 0.1) / 1000);

    user.loyaltyPoints += earnedPoints;
    await user.save();

    for (const item of (items || [])) {
      const prod = await Product.findById(item.id);
      if (prod) {
        const variant = prod.variants.find(v => v.name === item.variantName);
        if (variant && variant.stock >= item.quantity) {
          variant.stock -= item.quantity;
          await prod.save();
        }
      }
    }

    const newOrder = await Order.create({
      orderId,
      customerEmail: normalizedEmail,
      customerName: customerName || user.fullName,
      shippingAddress,
      paymentMethod: paymentMethod || 'COD',
      items,
      subtotal,
      discountCode: discountCode ? String(discountCode).trim().toUpperCase() : '',
      discountAmount: discountAmount + pointsDiscount,
      tax,
      shippingFee,
      totalAmount,
      earnedPoints,
      status: 'Pending',
      statusHistory: [{ status: 'Pending - Đã tiếp nhận đơn hàng', updatedAt: new Date() }]
    });

    let emailSent = false;
    try {
      emailSent = await sendOrderConfirmationEmail(newOrder, autoCreatedMsg);
    } catch (mailErr) {
      console.error('Lỗi gửi email xác nhận đơn hàng:', mailErr.message);
    }

    const statusNote = emailSent
      ? `Email xác nhận đã được gửi tới ${normalizedEmail}.`
      : `Đã lưu đơn hàng cho ${normalizedEmail} (chưa gửi được email — kiểm tra cấu hình SMTP nếu cần).`;

    res.json({
      success: true,
      message: `Đặt hàng thành công! ${statusNote}${autoCreatedMsg ? ' (' + autoCreatedMsg + ')' : ''}`,
      emailSent,
      order: newOrder,
      updatedLoyaltyPoints: user.loyaltyPoints
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/orders/history/:email', async (req, res) => {
  try {
    const orders = await Order.find({ customerEmail: String(req.params.email || '').trim().toLowerCase() }).sort({ createdAt: -1 });
    res.json({ success: true, orders });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 7. API QUẢN TRỊ ADMIN & THƯ VIỆN HÌNH ẢNH
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body;
  if (username === 'admin' && password === 'admin1234') {
    const adminToken = jwt.sign({ role: 'admin', username: 'admin' }, JWT_SECRET, { expiresIn: '1d' });
    return res.json({ success: true, token: adminToken, message: 'Đăng nhập Admin thành công!' });
  }
  return res.status(401).json({ success: false, message: 'Sai tài khoản hoặc mật khẩu Admin!' });
});

app.get('/api/admin/media', async (req, res) => {
  try {
    const mediaList = await Media.find().sort({ uploadedAt: -1 });
    res.json({ success: true, media: mediaList });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/admin/media', async (req, res) => {
  try {
    const { fileName, dataUrl } = req.body;
    if (!dataUrl) return res.json({ success: false, message: 'Dữ liệu ảnh trống!' });
    const newMedia = await Media.create({
      fileName: fileName || `image_${Date.now()}.png`,
      dataUrl
    });
    res.json({ success: true, media: newMedia });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/admin/media/:id', async (req, res) => {
  try {
    await Media.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/admin/stats', async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const totalOrders = await Order.countDocuments();
    const orders = await Order.find();
    const totalRevenue = orders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
    const totalProfit = Math.round(totalRevenue * 0.22);
    res.json({ success: true, totalUsers, totalOrders, totalRevenue, totalProfit });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/admin/analytics', async (req, res) => {
  try {
    const { timeframe = 'annual', startDate, endDate } = req.query;
    const orders = await Order.find().sort({ createdAt: 1 });
    const buckets = new Map();

    const getBucketKey = (date) => {
      const d = new Date(date);
      if (timeframe === 'weekly') {
        const weekNum = Math.ceil((((d - new Date(d.getFullYear(), 0, 1)) / 86400000) + new Date(d.getFullYear(), 0, 1).getDay() + 1) / 7);
        return `Tuần ${weekNum}/${d.getFullYear()}`;
      }
      if (timeframe === 'monthly') {
        return `Tháng ${d.getMonth() + 1}/${d.getFullYear()}`;
      }
      if (timeframe === 'quarterly') {
        const q = Math.floor(d.getMonth() / 3) + 1;
        return `Quý ${q}/${d.getFullYear()}`;
      }
      return `${d.getFullYear()}`;
    };

    const startObj = startDate ? new Date(startDate + 'T00:00:00') : null;
    const endObj = endDate ? new Date(endDate + 'T23:59:59') : null;

    for (const o of orders) {
      const created = new Date(o.createdAt);
      if (startObj && created < startObj) continue;
      if (endObj && created > endObj) continue;

      const key = getBucketKey(created);
      if (!buckets.has(key)) {
        buckets.set(key, { label: key, ordersCount: 0, revenue: 0, profit: 0, itemsCount: 0 });
      }
      const entry = buckets.get(key);
      const rev = Number(o.totalAmount || 0);
      const itemsQty = (o.items || []).reduce((s, it) => s + Number(it.quantity || 0), 0);
      entry.ordersCount += 1;
      entry.revenue += rev;
      entry.profit += Math.round(rev * 0.22);
      entry.itemsCount += itemsQty;
    }

    const series = Array.from(buckets.values());
    res.json({ success: true, series });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/admin/orders', async (req, res) => {
  try {
    const { page = 1, limit = 20, filter, startDate, endDate } = req.query;
    const query = {};
    const now = new Date();

    if (filter === 'today') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      query.createdAt = { $gte: start, $lte: end };
    } else if (filter === 'yesterday') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 0, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 59, 59, 999);
      query.createdAt = { $gte: start, $lte: end };
    } else if (filter === 'week') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7, 0, 0, 0, 0);
      query.createdAt = { $gte: start };
    } else if (filter === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      query.createdAt = { $gte: start };
    } else if (filter === 'range' && (startDate || endDate)) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate + 'T00:00:00');
      if (endDate) query.createdAt.$lte = new Date(endDate + 'T23:59:59');
    }

    const totalOrders = await Order.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(totalOrders / Number(limit)));
    const orders = await Order.find(query)
      .sort({ createdAt: -1 })
      .skip((Number(page) - 1) * Number(limit))
      .limit(Number(limit));

    res.json({ success: true, orders, currentPage: Number(page), totalPages, totalOrders });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/admin/orders/:id/status', async (req, res) => {
  try {
    const { status } = req.body;
    const order = await Order.findById(req.params.id);
    if (!order) return res.json({ success: false });

    order.status = status;
    order.statusHistory.unshift({ status: `${status} - Cập nhật bởi Admin`, updatedAt: new Date() });
    await order.save();
    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/admin/discounts', async (req, res) => {
  const discounts = await Discount.find().sort({ createdAt: -1 });
  res.json({ success: true, discounts });
});

app.post('/api/admin/discounts', async (req, res) => {
  try {
    const { code, discountPercent, maxUses } = req.body;
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(cleanCode)) {
      return res.json({ success: false, message: 'Mã giảm giá phải gồm đúng 5 ký tự chữ và số!' });
    }
    const limit = Math.min(10, Math.max(1, Number(maxUses) || 10));
    const newDiscount = await Discount.create({ code: cleanCode, discountPercent: Number(discountPercent), maxUses: limit });
    res.json({ success: true, discount: newDiscount });
  } catch (err) {
    res.json({ success: false, message: 'Mã đã tồn tại hoặc không hợp lệ!' });
  }
});

app.delete('/api/admin/discounts/:id', async (req, res) => {
  try {
    const deleted = await Discount.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.json({ success: false, message: 'Không tìm thấy mã giảm giá!' });
    }
    res.json({ success: true, message: `Đã xóa mã ${deleted.code}!` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/admin/users', async (req, res) => {
  const users = await User.find();
  res.json({ success: true, users });
});

app.put('/api/admin/users/:id/ban', async (req, res) => {
  const user = await User.findById(req.params.id);
  if (user) {
    user.isBanned = !user.isBanned;
    await user.save();
  }
  res.json({ success: true, user });
});

app.put('/api/user/profile', async (req, res) => {
  try {
    const { fullName, phone, gender, dob, email } = req.body;
    let targetEmail = email ? email.trim().toLowerCase() : '';

    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const decoded = jwt.verify(token, JWT_SECRET);
      if (decoded && decoded.email) {
        targetEmail = decoded.email.trim().toLowerCase();
      }
    }

    if (!targetEmail) {
      return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập lại!' });
    }

    const updateFields = {};
    if (typeof fullName === 'string' && fullName.trim()) updateFields.fullName = fullName.trim();
    if (typeof phone === 'string') updateFields.phone = phone.trim();
    if (typeof gender === 'string') updateFields.gender = gender;
    if (typeof dob === 'string') updateFields.dob = dob;

    const updatedUser = await User.findOneAndUpdate(
      { email: targetEmail },
      { $set: updateFields },
      { new: true }
    );

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng!' });
    }

    res.json({ success: true, user: updatedUser, message: 'Cập nhật hồ sơ thành công!' });
  } catch (err) {
    console.error('Lỗi cập nhật hồ sơ:', err);
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Phiên đăng nhập hết hạn, vui lòng đăng nhập lại!' });
    }
    res.status(500).json({ success: false, message: 'Lỗi server khi cập nhật hồ sơ.' });
  }
});

const verificationCodes = new Map();

app.post('/api/user/send-verification-code', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Thiếu địa chỉ email.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(404).json({ success: false, message: 'Email này chưa đăng ký tài khoản trên hệ thống!' });
    }
    if (normalizedEmail.endsWith('@facebook.com')) {
      return res.status(400).json({ success: false, message: 'Tài khoản Facebook không sử dụng mật khẩu nội bộ.' });
    }

    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
      return res.status(500).json({
        success: false,
        message: 'Chưa cấu hình SMTP_USER hoặc SMTP_PASS trên server.'
      });
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    verificationCodes.set(normalizedEmail, {
      code,
      expiresAt: Date.now() + 5 * 60 * 1000
    });

    await mailTransporter.sendMail({
      from: `"TechGear PC" <${process.env.SMTP_USER}>`,
      to: normalizedEmail,
      subject: 'Mã xác thực đổi mật khẩu - TechGear PC',
      text: `Mã xác thực 6 chữ số của bạn là: ${code}. Mã có hiệu lực trong 5 phút.`,
      html: `<p>Xin chào <strong>${user.fullName}</strong>,</p><p>Mã xác thực 6 chữ số để đặt lại mật khẩu trên <strong>TechGear PC</strong> là:</p><h2 style="letter-spacing:4px;">${code}</h2><p>Mã có hiệu lực trong 5 phút.</p>`
    });

    return res.json({
      success: true,
      message: `Đã gửi mã xác thực về ${normalizedEmail}. Vui lòng kiểm tra hộp thư (kể cả mục Spam).`
    });
  } catch (err) {
    console.error('Lỗi gửi email xác thực:', err);
    return res.status(500).json({
      success: false,
      message: 'Không thể gửi email xác thực. Kiểm tra lại cấu hình SMTP.'
    });
  }
});

app.post('/api/user/verify-code', (req, res) => {
  try {
    const { email, code } = req.body;
    if (!email || !code) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mã xác thực.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const record = verificationCodes.get(normalizedEmail);

    if (!record) {
      return res.status(400).json({ success: false, message: 'Mã không tồn tại hoặc đã được sử dụng.' });
    }
    if (Date.now() > record.expiresAt) {
      verificationCodes.delete(normalizedEmail);
      return res.status(400).json({ success: false, message: 'Mã xác thực đã hết hạn. Vui lòng gửi lại mã.' });
    }
    if (record.code !== code.trim()) {
      return res.status(400).json({ success: false, message: 'Mã xác thực 6 chữ số không chính xác!' });
    }

    return res.json({ success: true, message: 'Xác thực mã thành công! Vui lòng nhập mật khẩu mới.' });
  } catch (err) {
    console.error('Lỗi xác thực mã:', err);
    return res.status(500).json({ success: false, message: 'Lỗi server khi xác thực mã.' });
  }
});

app.post('/api/user/reset-password', async (req, res) => {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ thông tin.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const record = verificationCodes.get(normalizedEmail);

    if (!record) {
      return res.status(400).json({ success: false, message: 'Bạn chưa yêu cầu mã xác thực hoặc mã đã được sử dụng.' });
    }
    if (Date.now() > record.expiresAt) {
      verificationCodes.delete(normalizedEmail);
      return res.status(400).json({ success: false, message: 'Mã xác thực đã hết hạn. Vui lòng gửi lại mã mới.' });
    }
    if (record.code !== code.trim()) {
      return res.status(400).json({ success: false, message: 'Mã xác thực 6 chữ số không chính xác!' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const updatedUser = await User.findOneAndUpdate(
      { email: normalizedEmail },
      { password: hashedPassword },
      { new: true }
    );

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản!' });
    }

    verificationCodes.delete(normalizedEmail);
    return res.json({ success: true, message: 'Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.' });
  } catch (err) {
    console.error('Lỗi đặt lại mật khẩu:', err);
    return res.status(500).json({ success: false, message: 'Lỗi server khi đặt lại mật khẩu.' });
  }
});

// Đổi mật khẩu qua JWT token + bcrypt
app.post('/api/user/change-password', async (req, res) => {
  try {
    const { oldPassword, newPassword, email } = req.body;
    let targetEmail = email ? String(email).trim().toLowerCase() : '';

    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const decoded = jwt.verify(token, JWT_SECRET);
      if (decoded && decoded.email) {
        targetEmail = String(decoded.email).trim().toLowerCase();
      }
    }

    if (!targetEmail) {
      return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập lại!' });
    }
    if (!oldPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mật khẩu cũ và mật khẩu mới!' });
    }

    const user = await User.findOne({ email: targetEmail });
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng!' });
    }

    const isMatch = await bcrypt.compare(oldPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Mật khẩu cũ không chính xác!' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    return res.json({ success: true, message: 'Đổi mật khẩu thành công!' });
  } catch (err) {
    console.error('Lỗi đổi mật khẩu:', err);
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Phiên đăng nhập hết hạn, vui lòng đăng nhập lại!' });
    }
    return res.status(500).json({ success: false, message: 'Lỗi server khi đổi mật khẩu.' });
  }
});

function normalizeOptionGroups(groups) {
  if (!Array.isArray(groups)) return [];
  return groups
    .map(g => ({
      name: String(g?.name || '').trim(),
      values: Array.isArray(g?.values)
        ? g.values.map(v => String(v || '').trim()).filter(Boolean)
        : String(g?.values || '')
            .split(',')
            .map(v => v.trim())
            .filter(Boolean)
    }))
    .filter(g => g.name && g.values.length > 0);
}

function normalizeVariants(variants, fallbackPrice, fallbackImage) {
  const basePrice = Number(fallbackPrice) || 0;
  if (Array.isArray(variants) && variants.length > 0) {
    return variants
      .filter(v => v && String(v.name || '').trim() !== '')
      .map(v => ({
        name: String(v.name).trim(),
        price: Number(v.price) >= 0 ? Number(v.price) : basePrice,
        stock: Number(v.stock) >= 0 ? Math.floor(Number(v.stock)) : 0,
        image: v.image || fallbackImage || ''
      }));
  }
  return [
    { name: "Tiêu Chuẩn", price: basePrice, stock: 20, image: fallbackImage || '' }
  ];
}

app.post('/api/admin/products', async (req, res) => {
  try {
    const { name, brand, category, price, shortDesc, images, optionGroups, variants, tags, isNewProduct, isBestSeller } = req.body;
    const safeName = String(name || 'Sản phẩm mới').trim();
    const fallbackImg = createSvgPlaceholder(safeName.toUpperCase(), '#1e293b');

    let finalImages = [];
    if (Array.isArray(images) && images.length > 0) {
      finalImages = images;
    } else {
      finalImages = [fallbackImg, fallbackImg, fallbackImg];
    }

    const parsedOptionGroups = normalizeOptionGroups(optionGroups);
    const parsedVariants = normalizeVariants(variants, price, finalImages[0]);
    const resolvedBasePrice = Number(price) > 0
      ? Number(price)
      : Number(parsedVariants[0]?.price || 0);

    const parsedTags = Array.isArray(tags)
      ? tags.map(t => String(t || '').trim()).filter(Boolean)
      : String(tags || '')
          .split(',')
          .map(t => t.trim())
          .filter(Boolean);

    const newProd = await Product.create({
      name: safeName,
      brand: String(brand || '').trim(),
      category: String(category || '').trim(),
      tags: parsedTags,
      price: resolvedBasePrice,
      isNewProduct: isNewProduct !== undefined ? Boolean(isNewProduct) : true,
      isBestSeller: Boolean(isBestSeller),
      shortDesc: shortDesc || "Sản phẩm linh kiện PC & Ngoại vi chính hãng.\nBảo hành 36 tháng toàn quốc.\nHiệu năng vượt trội cho dàn máy.\nTương thích chuẩn quốc tế.\nHỗ trợ lắp đặt miễn phí.",
      images: finalImages,
      optionGroups: parsedOptionGroups,
      variants: parsedVariants
    });

    res.json({ success: true, product: newProd });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/admin/products/:id', async (req, res) => {
  try {
    const { name, brand, category, price, shortDesc, images, optionGroups, variants, tags, isNewProduct, isBestSeller } = req.body;
    const product = await Product.findById(req.params.id);
    if (!product) return res.json({ success: false, message: 'Không tìm thấy sản phẩm!' });

    if (name !== undefined) product.name = String(name).trim() || product.name;
    if (brand !== undefined) product.brand = String(brand).trim();
    if (category !== undefined) product.category = String(category).trim();
    if (shortDesc !== undefined) product.shortDesc = shortDesc;
    if (typeof isNewProduct === 'boolean') product.isNewProduct = isNewProduct;
    if (typeof isBestSeller === 'boolean') product.isBestSeller = isBestSeller;

    if (tags !== undefined) {
      product.tags = Array.isArray(tags)
        ? tags.map(t => String(t || '').trim()).filter(Boolean)
        : String(tags || '')
            .split(',')
            .map(t => t.trim())
            .filter(Boolean);
    }

    if (Array.isArray(images)) {
      product.images = images.length > 0 ? images : [fallbackImg, fallbackImg, fallbackImg];
    }

    const fallbackImg = (product.images && product.images[0]) || '';

    if (optionGroups !== undefined) {
      product.optionGroups = normalizeOptionGroups(optionGroups);
    }

    if (Array.isArray(variants)) {
      const basePriceForVariants = Number(price) > 0 ? Number(price) : Number(product.price || 0);
      product.variants = normalizeVariants(variants, basePriceForVariants, fallbackImg);
      if (product.variants.length > 0 && !(Number(price) > 0)) {
        product.price = Number(product.variants[0].price) || product.price;
      }
    }

    if (Number(price) > 0) {
      product.price = Number(price);
      if (!Array.isArray(variants) && product.variants && product.variants.length > 0) {
        product.variants[0].price = Number(price);
      }
    }

    await product.save();
    res.json({ success: true, product, message: 'Cập nhật sản phẩm thành công!' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/admin/products/:id', async (req, res) => {
  await Product.findByIdAndDelete(req.params.id);
  res.json({ success: true });
});

app.get('/api/admin/reviews', async (req, res) => {
  try {
    const products = await Product.find({}, 'name images reviews');
    const allReviews = [];

    products.forEach(prod => {
      if (prod.reviews && prod.reviews.length > 0) {
        prod.reviews.forEach(rev => {
          allReviews.push({
            productId: prod._id,
            productName: prod.name,
            productImage: prod.images[0],
            reviewId: rev._id,
            user: rev.user,
            rating: rev.rating,
            comment: rev.comment,
            adminReply: rev.adminReply || '',
            createdAt: rev.createdAt
          });
        });
      }
    });

    allReviews.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ success: true, reviews: allReviews });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/admin/reviews/:productId/:reviewId', async (req, res) => {
  try {
    const { productId, reviewId } = req.params;
    const product = await Product.findById(productId);
    if (!product) return res.json({ success: false, message: 'Không tìm thấy sản phẩm!' });

    product.reviews = product.reviews.filter(r => r._id.toString() !== reviewId);
    await product.save();

    const wsPayload = JSON.stringify({
      type: 'DELETE_REVIEW',
      productId: String(product._id),
      reviewId: String(reviewId)
    });

    wss.clients.forEach((client) => {
      if (client.readyState === client.OPEN) {
        client.send(wsPayload);
      }
    });

    res.json({ success: true, message: 'Đã xóa đánh giá thành công!' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/admin/reviews/:productId/:reviewId/reply', async (req, res) => {
  try {
    const { productId, reviewId } = req.params;
    const { adminReply } = req.body;

    const product = await Product.findById(productId);
    if (!product) return res.json({ success: false, message: 'Không tìm thấy sản phẩm!' });

    const review = product.reviews.id(reviewId);
    if (!review) return res.json({ success: false, message: 'Không tìm thấy đánh giá!' });

    review.adminReply = adminReply;
    await product.save();
    res.json({ success: true, message: 'Đã gửi phản hồi thành công!', review });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/admin/users/:id', async (req, res) => {
  try {
    const { fullName, phone, gender, dob, loyaltyPoints, defaultAddress } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) return res.json({ success: false, message: 'Không tìm thấy người dùng!' });

    if (typeof fullName === 'string' && fullName.trim()) {
      user.fullName = fullName.trim();
    }
    if (typeof phone === 'string') {
      user.phone = phone.trim();
    }
    if (typeof gender === 'string') {
      user.gender = gender;
    }
    if (typeof dob === 'string') {
      user.dob = dob;
    }
    if (loyaltyPoints !== undefined && loyaltyPoints !== '') {
      user.loyaltyPoints = Math.max(0, Math.floor(Number(loyaltyPoints) || 0));
    }

    if (typeof defaultAddress === 'string' && defaultAddress.trim()) {
      const cleanAddr = defaultAddress.trim();
      if (!Array.isArray(user.addresses) || user.addresses.length === 0) {
        user.addresses = [{
          recipient: user.fullName,
          phone: user.phone || '0909123456',
          address: cleanAddr,
          isDefault: true
        }];
      } else {
        const defIdx = user.addresses.findIndex(a => a.isDefault);
        const targetIdx = defIdx >= 0 ? defIdx : 0;
        user.addresses.forEach((a, i) => {
          a.isDefault = i === targetIdx;
        });
        user.addresses[targetIdx].address = cleanAddr;
        user.addresses[targetIdx].recipient = user.fullName;
        if (user.phone) user.addresses[targetIdx].phone = user.phone;
      }
    }

    await user.save();
    res.json({ success: true, user, message: 'Đã cập nhật thông tin người dùng!' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 8. WEBSOCKET REALTIME REVIEWS
wss.on('connection', (ws) => {
  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      wss.clients.forEach(client => {
        if (client.readyState === client.OPEN) {
          client.send(JSON.stringify(data));
        }
      });
    } catch (e) {}
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 Website TechGear PC đang chạy tại: http://localhost:${PORT}`);
  console.log(`🔐 Trang Đăng nhập/Đăng ký tại: http://localhost:${PORT}/login`);
  console.log(`🛠️ Trang Quản trị Admin tại: http://localhost:${PORT}/admin`);
});