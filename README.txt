DỰ ÁN: TECHGEAR PC - WEBSITE THƯƠNG MẠI ĐIỆN TỬ MÁY TÍNH & LINH KIỆN PC

Link Demo: https://youtu.be/_kENQru6m50

1. GIỚI THIỆU DỰ ÁN

TechGear PC là hệ thống thương mại điện tử chuyên kinh doanh máy tính, laptop gaming, 

linh kiện PC (CPU, VGA, RAM, Storage, Monitors) và thiết bị ngoại vi chính hãng.



Các chức năng chính đã hoàn thiện:

- Khách hàng (Storefront):

  * Đăng ký, đăng nhập tài khoản nội bộ; đăng nhập bằng Google & Facebook OAuth.

  * Quản lý hồ sơ cá nhân, quản lý nhiều địa chỉ giao hàng, đổi/khôi phục mật khẩu 

    qua mã xác thực 6 số gửi về Email (SMTP).

  * Trang chủ hiển thị New Products, Best Sellers và 3 danh mục riêng biệt 

    (Laptops, Monitors, Storage) kèm phân trang.

  * Danh mục sản phẩm hỗ trợ tìm kiếm từ khóa, lọc theo danh mục/thương hiệu/khoảng giá,

    sắp xếp theo 4 tiêu chí (Tên A-Z, Z-A, Giá tăng/giảm) và phân trang.

  * Chi tiết sản phẩm hiển thị nhiều biến thể (cấu hình/màu sắc) với giá và tồn kho 

    độc lập, mô tả chi tiết, thư viện hình ảnh và bình luận/đánh giá realtime qua WebSocket.

  * Giỏ hàng cập nhật không cần tải lại trang; hỗ trợ mua hàng không cần đăng nhập 

    (tự động tạo tài khoản); áp dụng mã giảm giá 5 ký tự (tối đa 10 lượt); tích điểm 

    thưởng 10% giá trị đơn hàng và quy đổi điểm ở đơn sau.

  * Thanh toán COD hoặc quét mã QR (MoMo/ZaloPay/VNPay Sandbox); hiển thị màn hình 

    Order Success và tự động gửi email xác nhận đơn hàng chi tiết.

  * Theo dõi lịch sử đơn hàng và lịch sử cập nhật trạng thái (mới nhất ở trên).



- Quản trị viên (Admin Portal):

  * Dashboard thống kê tổng quan (người dùng, đơn hàng, doanh thu, lợi nhuận) và 

    biểu đồ phân tích theo thời gian (Tuần, Tháng, Quý, Năm, khoảng ngày).

  * Quản lý sản phẩm, biến thể, tồn kho và hình ảnh.

  * Quản lý đơn hàng: lọc theo thời gian (Hôm nay, Hôm qua, Tuần này, Tháng này, 

    khoảng ngày) và cập nhật trạng thái đơn hàng.

  * Quản lý mã giảm giá (tạo mã 5 ký tự, giới hạn tối đa 10 lượt dùng, theo dõi lượt dùng).

  * Quản lý tài khoản người dùng (xem danh sách, khóa/mở khóa tài khoản).




2. CẤU TRÚC THƯ MỤC DỰ ÁN

project-root/
├── server/
│   └── server.js           # Backend Express, MongoDB Mongoose, JWT, WebSocket, SMTP
├── public/
│   ├── index.html          # Giao diện trang chủ, danh mục, chi tiết SP,, giỏ hàng, hồ sơ người dùng
│   ├── app.js              # Logic xử lý Frontend, Cart, Checkout, WebSocket
│   ├── login.html          # Giao diện Đăng nhập, Đăng ký, Quên mật khẩu, OAuth
│   ├── admin.html          # Giao diện Quản trị viên (Dashboard, SP, Đơn hàng, Voucher, User)
│   └── styles.css          # Định dạng giao diện toàn hệ thống
├── Dockerfile              # Cấu hình đóng gói image Node.js
├── docker-compose.yml      # Khởi chạy đồng thời dịch vụ Web (Node.js) và MongoDB
├── package.json            # Danh sách thư viện phụ thuộc
└── .env                    # Biến môi trường cấu hình hệ thống (SMTP, OAuth, JWT)


3. HƯỚNG DẪN CÀI ĐẶT & CHẠY CHƯƠNG TRÌNH

Yêu cầu: Máy đã cài đặt Docker & Docker Compose (hoặc Node.js v18+ & MongoDB 6.0+). 
         Các thông số cổng, cơ sở dữ liệu, SMTP và OAuth được cấu hình sẵn trong file `.env`.


Chạy bằng Docker Compose 

  Bước 1: Mở Terminal / Command Prompt tại thư mục gốc chứa file `docker-compose.yml`.

  Bước 2: Chạy lệnh khởi động hệ thống:

          docker compose up -d --build

  Bước 3: Đợi khoảng 10-15 giây để MongoDB và server khởi tạo dữ liệu mẫu tự động.


4. ĐƯỜNG DẪN TRUY CẬP & TÀI KHOẢN KIỂM THỬ (DEMO)

- Trang chủ cửa hàng:         http://localhost:3000

- Trang Đăng nhập / Đăng ký:  http://localhost:3000/login

- Trang Quản trị Admin:       http://localhost:3000/admin


Thông tin đăng nhập Admin:

- Tên đăng nhập: admin

- Mật khẩu:      admin1234


Mã giảm giá mẫu có sẵn trong hệ thống (tối đa 10 lượt sử dụng):

- PC10K  (Giảm 10% giá trị đơn hàng)

- TDTU2  (Giảm 15% giá trị đơn hàng)


