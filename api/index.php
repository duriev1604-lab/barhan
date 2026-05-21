<?php
/**
 * index.php — единая точка входа для всего API.
 * Сюда направляются все запросы вида /api/... (через .htaccess).
 */

require_once __DIR__ . '/bootstrap.php';

// ---- Определяем путь и метод ----
$method = $_SERVER['REQUEST_METHOD'];

// Путь после /api/ . Поддерживаем 2 способа маршрутизации:
//   1) .htaccess передаёт путь в параметре ?route=...
//   2) разбор REQUEST_URI вручную (запасной вариант)
$route = '';
if (isset($_GET['route'])) {
    $route = $_GET['route'];
} else {
    $uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    $pos = strpos($uri, '/api/');
    if ($pos !== false) {
        $route = substr($uri, $pos + 5);
    }
}
$route = trim($route, '/');
$parts = $route === '' ? [] : explode('/', $route);

// Поддержка method-override (форма отправляет POST с _method=PUT/DELETE)
if ($method === 'POST' && !empty($_POST['_method'])) {
    $mo = strtoupper($_POST['_method']);
    if (in_array($mo, ['PUT', 'PATCH', 'DELETE'], true)) {
        $method = $mo;
    }
}

// =============================================================
//  МАРШРУТИЗАЦИЯ
// =============================================================
try {
    // ---- Категории ----
    if ($route === 'categories' && $method === 'GET') {
        json_response(array_values(CATEGORIES));
    }

    // ---- Список товаров ----
    if ($route === 'products' && $method === 'GET') {
        handle_products_list();
    }

    // ---- Один товар ----
    if (count($parts) === 2 && $parts[0] === 'products' && $method === 'GET') {
        handle_product_one((int) $parts[1]);
    }

    // ---- Оформление заказа ----
    if ($route === 'orders' && $method === 'POST') {
        handle_order_create();
    }

    // ---- Админ: вход / выход / профиль / пароль ----
    if ($route === 'admin/login' && $method === 'POST')    handle_admin_login();
    if ($route === 'admin/logout' && $method === 'POST')   handle_admin_logout();
    if ($route === 'admin/me' && $method === 'GET')        handle_admin_me();
    if ($route === 'admin/password' && $method === 'POST') handle_admin_password();

    // ---- Админ: товары ----
    if ($route === 'admin/products' && $method === 'GET')  handle_admin_products_list();
    if ($route === 'admin/products' && $method === 'POST') handle_admin_product_create();
    if (count($parts) === 3 && $parts[0] === 'admin' && $parts[1] === 'products') {
        $pid = (int) $parts[2];
        if ($method === 'PUT')    handle_admin_product_update($pid);
        if ($method === 'DELETE') handle_admin_product_delete($pid);
    }

    // ---- Админ: заявки ----
    if ($route === 'admin/orders' && $method === 'GET') handle_admin_orders_list();
    if (count($parts) === 3 && $parts[0] === 'admin' && $parts[1] === 'orders') {
        $oid = (int) $parts[2];
        if ($method === 'PATCH')  handle_admin_order_update($oid);
        if ($method === 'DELETE') handle_admin_order_delete($oid);
    }

    // ---- Админ: статистика ----
    if ($route === 'admin/stats' && $method === 'GET') handle_admin_stats();

    // Ничего не подошло
    json_response(['error' => 'Маршрут не найден'], 404);

} catch (Throwable $e) {
    json_response(['error' => 'Ошибка сервера: ' . $e->getMessage()], 500);
}


// =============================================================
//  ПУБЛИЧНОЕ API
// =============================================================

function handle_products_list() {
    $sql = 'SELECT * FROM products WHERE 1=1';
    $args = [];

    $category = $_GET['category'] ?? '';
    if ($category !== '' && $category !== 'Все') {
        $sql .= ' AND category = ?';
        $args[] = $category;
    }
    $search = trim($_GET['search'] ?? '');
    if ($search !== '') {
        $sql .= ' AND (name LIKE ? OR description LIKE ?)';
        $args[] = '%' . $search . '%';
        $args[] = '%' . $search . '%';
    }
    $sort = $_GET['sort'] ?? '';
    if ($sort === 'price_asc')      $sql .= ' ORDER BY price ASC';
    elseif ($sort === 'price_desc') $sql .= ' ORDER BY price DESC';
    else                            $sql .= ' ORDER BY id DESC';

    $stmt = db()->prepare($sql);
    $stmt->execute($args);
    $rows = array_map('product_out', $stmt->fetchAll());
    json_response($rows);
}

function handle_product_one($id) {
    $stmt = db()->prepare('SELECT * FROM products WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) json_response(['error' => 'Товар не найден'], 404);
    json_response(product_out($row));
}

function handle_order_create() {
    $body = json_body();
    $consent = !empty($body['consent']);
    $name    = trim($body['customer_name'] ?? '');
    $phone   = trim($body['phone'] ?? '');
    $email   = trim($body['email'] ?? '');
    $address = trim($body['address'] ?? '');
    $comment = trim($body['comment'] ?? '');
    $items   = $body['items'] ?? [];

    if (!$consent) {
        json_response(['error' => 'Необходимо согласие на обработку персональных данных'], 400);
    }
    if (mb_strlen($name) < 2) {
        json_response(['error' => 'Укажите имя'], 400);
    }
    if (!preg_match('/^[\d\s+()\-]{7,20}$/', $phone)) {
        json_response(['error' => 'Укажите корректный телефон'], 400);
    }
    if (!is_array($items) || count($items) === 0) {
        json_response(['error' => 'Корзина пуста'], 400);
    }

    // Пересчёт суммы на сервере по актуальным ценам — защита от подмены.
    $lineItems = [];
    $total = 0;
    foreach ($items as $it) {
        $pid = (int) ($it['id'] ?? 0);
        if ($pid <= 0) continue;
        $stmt = db()->prepare('SELECT * FROM products WHERE id = ?');
        $stmt->execute([$pid]);
        $product = $stmt->fetch();
        if (!$product) continue;
        $stock = (int) $product['stock'];
        if ($stock <= 0) continue;
        $requested = max(1, (int) ($it['qty'] ?? 1));
        $qty = min($requested, $stock, 99);
        $sum = (int) $product['price'] * $qty;
        $total += $sum;
        $lineItems[] = [
            'product_id' => (int) $product['id'],
            'name'       => $product['name'],
            'price'      => (int) $product['price'],
            'qty'        => $qty,
            'sum'        => $sum,
        ];
    }
    if (count($lineItems) === 0) {
        json_response(['error' => 'Товары в корзине недоступны'], 400);
    }

    $pdo = db();
    $pdo->beginTransaction();
    $stmt = $pdo->prepare(
        'INSERT INTO orders (customer_name, phone, email, address, comment, total, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, "new", NOW())'
    );
    $stmt->execute([$name, $phone, $email, $address, $comment, $total]);
    $orderId = (int) $pdo->lastInsertId();

    $itemStmt = $pdo->prepare(
        'INSERT INTO order_items (order_id, product_id, name, price, qty, sum)
         VALUES (?, ?, ?, ?, ?, ?)'
    );
    foreach ($lineItems as $li) {
        $itemStmt->execute([$orderId, $li['product_id'], $li['name'], $li['price'], $li['qty'], $li['sum']]);
    }
    $pdo->commit();

    json_response(['ok' => true, 'order_id' => $orderId, 'total' => $total], 201);
}


// =============================================================
//  АДМИН: АВТОРИЗАЦИЯ
// =============================================================

function handle_admin_login() {
    $body = json_body();
    $login = $body['login'] ?? '';
    $password = (string) ($body['password'] ?? '');

    $stmt = db()->prepare('SELECT * FROM users WHERE login = ?');
    $stmt->execute([$login]);
    $user = $stmt->fetch();

    if (!$user || !password_verify($password, $user['password_hash'])) {
        json_response(['error' => 'Неверный логин или пароль'], 401);
    }

    start_admin_session();
    session_regenerate_id(true);
    $_SESSION['admin_id'] = (int) $user['id'];
    $_SESSION['admin_login'] = $user['login'];

    json_response(['ok' => true, 'login' => $user['login']]);
}

function handle_admin_logout() {
    start_admin_session();
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000,
            $p['path'], $p['domain'], $p['secure'], $p['httponly']);
    }
    session_destroy();
    json_response(['ok' => true]);
}

function handle_admin_me() {
    $admin = require_admin();
    json_response(['login' => $admin['login'], 'role' => $admin['role']]);
}

function handle_admin_password() {
    $admin = require_admin();
    $body = json_body();
    $current = (string) ($body['current'] ?? '');
    $next = (string) ($body['next'] ?? '');

    $stmt = db()->prepare('SELECT * FROM users WHERE id = ?');
    $stmt->execute([$admin['id']]);
    $user = $stmt->fetch();

    if (!$user || !password_verify($current, $user['password_hash'])) {
        json_response(['error' => 'Текущий пароль неверен'], 400);
    }
    if (mb_strlen($next) < 5) {
        json_response(['error' => 'Новый пароль слишком короткий (мин. 5 символов)'], 400);
    }
    $hash = password_hash($next, PASSWORD_BCRYPT);
    $upd = db()->prepare('UPDATE users SET password_hash = ? WHERE id = ?');
    $upd->execute([$hash, $admin['id']]);
    json_response(['ok' => true]);
}


// =============================================================
//  АДМИН: ТОВАРЫ
// =============================================================

function handle_admin_products_list() {
    require_admin();
    $rows = db()->query('SELECT * FROM products ORDER BY id DESC')->fetchAll();
    json_response(array_map('product_out', $rows));
}

function parse_product_post() {
    $category = $_POST['category'] ?? '';
    if (!in_array($category, CATEGORIES, true)) $category = 'Ароматы';
    return [
        'name'        => trim($_POST['name'] ?? ''),
        'price'       => max(0, (int) ($_POST['price'] ?? 0)),
        'old_price'   => max(0, (int) ($_POST['old_price'] ?? 0)),
        'category'    => $category,
        'stock'       => max(0, (int) ($_POST['stock'] ?? 0)),
        'description' => trim($_POST['description'] ?? ''),
    ];
}

/**
 * Обрабатывает загруженный файл изображения.
 * Возвращает URL-путь либо null, если файл не передан.
 */
function handle_image_upload() {
    if (empty($_FILES['image']) || $_FILES['image']['error'] === UPLOAD_ERR_NO_FILE) {
        return null;
    }
    $file = $_FILES['image'];
    if ($file['error'] !== UPLOAD_ERR_OK) {
        json_response(['error' => 'Ошибка загрузки файла'], 400);
    }
    if ($file['size'] > MAX_UPLOAD_BYTES) {
        json_response(['error' => 'Файл слишком большой (макс. 8 МБ)'], 400);
    }
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mime = finfo_file($finfo, $file['tmp_name']);
    finfo_close($finfo);
    $allowed = [
        'image/jpeg' => '.jpg', 'image/pjpeg' => '.jpg',
        'image/png'  => '.png', 'image/webp'  => '.webp',
        'image/gif'  => '.gif',
    ];
    if (!isset($allowed[$mime])) {
        json_response(['error' => 'Допустимы только изображения (jpg, png, webp, gif)'], 400);
    }
    if (!is_dir(UPLOAD_DIR)) {
        @mkdir(UPLOAD_DIR, 0775, true);
    }
    $fname = 'p_' . time() . '_' . bin2hex(random_bytes(4)) . $allowed[$mime];
    $dest = UPLOAD_DIR . '/' . $fname;
    if (!move_uploaded_file($file['tmp_name'], $dest)) {
        json_response(['error' => 'Не удалось сохранить файл. Проверьте права на папку uploads'], 500);
    }
    return UPLOAD_URL . '/' . $fname;
}

function delete_old_upload($imagePath) {
    if ($imagePath && strpos($imagePath, UPLOAD_URL . '/') === 0) {
        $file = UPLOAD_DIR . '/' . basename($imagePath);
        if (is_file($file)) @unlink($file);
    }
}

function handle_admin_product_create() {
    require_admin();
    $data = parse_product_post();
    if ($data['name'] === '')   json_response(['error' => 'Укажите название товара'], 400);
    if ($data['price'] <= 0)    json_response(['error' => 'Укажите цену больше нуля'], 400);

    $image = handle_image_upload() ?? '/assets/seed-1.jpg';

    $stmt = db()->prepare(
        'INSERT INTO products (name, price, old_price, category, stock, description, image, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW())'
    );
    $stmt->execute([
        $data['name'], $data['price'], $data['old_price'], $data['category'],
        $data['stock'], $data['description'], $image,
    ]);
    $id = (int) db()->lastInsertId();
    $row = db()->query('SELECT * FROM products WHERE id = ' . $id)->fetch();
    json_response(product_out($row), 201);
}

function handle_admin_product_update($id) {
    require_admin();
    $stmt = db()->prepare('SELECT * FROM products WHERE id = ?');
    $stmt->execute([$id]);
    $existing = $stmt->fetch();
    if (!$existing) json_response(['error' => 'Товар не найден'], 404);

    $data = parse_product_post();
    if ($data['name'] === '') json_response(['error' => 'Укажите название товара'], 400);
    if ($data['price'] <= 0)  json_response(['error' => 'Укажите цену больше нуля'], 400);

    $newImage = handle_image_upload();
    if ($newImage !== null) {
        delete_old_upload($existing['image']);
        $image = $newImage;
    } else {
        $image = $existing['image'];
    }

    $upd = db()->prepare(
        'UPDATE products SET name=?, price=?, old_price=?, category=?, stock=?, description=?, image=?
         WHERE id=?'
    );
    $upd->execute([
        $data['name'], $data['price'], $data['old_price'], $data['category'],
        $data['stock'], $data['description'], $image, $id,
    ]);
    $row = db()->query('SELECT * FROM products WHERE id = ' . (int) $id)->fetch();
    json_response(product_out($row));
}

function handle_admin_product_delete($id) {
    require_admin();
    $stmt = db()->prepare('SELECT * FROM products WHERE id = ?');
    $stmt->execute([$id]);
    $existing = $stmt->fetch();
    if (!$existing) json_response(['error' => 'Товар не найден'], 404);

    delete_old_upload($existing['image']);
    $del = db()->prepare('DELETE FROM products WHERE id = ?');
    $del->execute([$id]);
    json_response(['ok' => true]);
}


// =============================================================
//  АДМИН: ЗАЯВКИ (ЗАКАЗЫ)
// =============================================================

function fetch_order_items($orderId) {
    $stmt = db()->prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC');
    $stmt->execute([$orderId]);
    $items = [];
    foreach ($stmt->fetchAll() as $r) {
        $items[] = [
            'product_id' => (int) $r['product_id'],
            'name'       => $r['name'],
            'price'      => (int) $r['price'],
            'qty'        => (int) $r['qty'],
            'sum'        => (int) $r['sum'],
        ];
    }
    return $items;
}

function handle_admin_orders_list() {
    require_admin();
    $status = $_GET['status'] ?? '';
    if ($status !== '' && in_array($status, ORDER_STATUSES, true)) {
        $stmt = db()->prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC');
        $stmt->execute([$status]);
        $rows = $stmt->fetchAll();
    } else {
        $rows = db()->query('SELECT * FROM orders ORDER BY id DESC')->fetchAll();
    }
    $out = [];
    foreach ($rows as $row) {
        $out[] = order_out($row, fetch_order_items($row['id']));
    }
    json_response($out);
}

function handle_admin_order_update($id) {
    require_admin();
    $stmt = db()->prepare('SELECT * FROM orders WHERE id = ?');
    $stmt->execute([$id]);
    $order = $stmt->fetch();
    if (!$order) json_response(['error' => 'Заявка не найдена'], 404);

    $body = json_body();
    $status = $body['status'] ?? '';
    if (!in_array($status, ORDER_STATUSES, true)) {
        json_response(['error' => 'Недопустимый статус'], 400);
    }
    $upd = db()->prepare('UPDATE orders SET status = ? WHERE id = ?');
    $upd->execute([$status, $id]);
    $row = db()->query('SELECT * FROM orders WHERE id = ' . (int) $id)->fetch();
    json_response(order_out($row, fetch_order_items($id)));
}

function handle_admin_order_delete($id) {
    require_admin();
    $stmt = db()->prepare('SELECT * FROM orders WHERE id = ?');
    $stmt->execute([$id]);
    if (!$stmt->fetch()) json_response(['error' => 'Заявка не найдена'], 404);

    db()->prepare('DELETE FROM order_items WHERE order_id = ?')->execute([$id]);
    db()->prepare('DELETE FROM orders WHERE id = ?')->execute([$id]);
    json_response(['ok' => true]);
}


// =============================================================
//  АДМИН: СТАТИСТИКА
// =============================================================

function handle_admin_stats() {
    require_admin();
    $pdo = db();

    $productCount = (int) $pdo->query('SELECT COUNT(*) FROM products')->fetchColumn();
    $orderCount   = (int) $pdo->query('SELECT COUNT(*) FROM orders')->fetchColumn();

    $byStatus = [];
    foreach (ORDER_STATUSES as $s) $byStatus[$s] = 0;
    $rows = $pdo->query('SELECT status, COUNT(*) AS c FROM orders GROUP BY status')->fetchAll();
    foreach ($rows as $r) {
        if (isset($byStatus[$r['status']])) $byStatus[$r['status']] = (int) $r['c'];
    }

    $revenue = (int) $pdo->query(
        'SELECT COALESCE(SUM(total), 0) FROM orders WHERE status = "completed"'
    )->fetchColumn();

    json_response([
        'products'   => $productCount,
        'orders'     => $orderCount,
        'new_orders' => $byStatus['new'],
        'revenue'    => $revenue,
        'by_status'  => $byStatus,
    ]);
}
