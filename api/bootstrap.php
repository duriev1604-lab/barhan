<?php
/**
 * bootstrap.php — общий код для всех API-скриптов:
 * подключение к базе, вспомогательные функции, авторизация.
 */

require_once __DIR__ . '/config.php';

// Запасной вариант, если на хостинге нет расширения mbstring
if (!function_exists('mb_strlen')) {
    function mb_strlen($s, $enc = null) { return strlen(utf8_decode((string) $s)); }
}

// ---- Категории и статусы (как в Node-версии) ----
const CATEGORIES = [
    'Новинки', 'Ароматы', 'Флаконы', 'Пробники', 'Импорт', 'Мужской',
    'Женский', 'Наборы', 'Супер-скидки', 'Масляные', 'Разлив', 'Акции',
    'Итальянский', 'Дубайский',
];
const ORDER_STATUSES = ['new', 'processing', 'shipped', 'completed', 'cancelled'];

// ---- Подключение к базе данных (PDO) ----
function db() {
    static $pdo = null;
    if ($pdo === null) {
        $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=' . DB_CHARSET;
        try {
            $pdo = new PDO($dsn, DB_USER, DB_PASS, [
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES   => false,
            ]);
        } catch (PDOException $e) {
            json_response(['error' => 'Ошибка подключения к базе данных. Проверьте config.php'], 500);
        }
    }
    return $pdo;
}

// ---- Ответ в формате JSON ----
function json_response($data, $status = 200) {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

// ---- Тело запроса в формате JSON ----
function json_body() {
    $raw = file_get_contents('php://input');
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

// ---- Сессия администратора ----
function start_admin_session() {
    if (session_status() !== PHP_SESSION_ACTIVE) {
        session_name('barhan_sid');
        session_start();
    }
}

function current_admin() {
    start_admin_session();
    if (!empty($_SESSION['admin_id']) && !empty($_SESSION['admin_login'])) {
        return [
            'id'    => (int) $_SESSION['admin_id'],
            'login' => $_SESSION['admin_login'],
            'role'  => 'admin',
        ];
    }
    return null;
}

function require_admin() {
    $admin = current_admin();
    if (!$admin) {
        json_response(['error' => 'Требуется авторизация'], 401);
    }
    return $admin;
}

// ---- Преобразование строки товара из БД к нужному виду ----
function product_out($row) {
    return [
        'id'          => (int) $row['id'],
        'name'        => $row['name'],
        'price'       => (int) $row['price'],
        'old_price'   => (int) $row['old_price'],
        'category'    => $row['category'],
        'stock'       => (int) $row['stock'],
        'description' => $row['description'],
        'image'       => $row['image'],
        'created_at'  => $row['created_at'],
    ];
}

// ---- Преобразование строки заявки из БД ----
function order_out($row, $items) {
    return [
        'id'            => (int) $row['id'],
        'customer_name' => $row['customer_name'],
        'phone'         => $row['phone'],
        'email'         => $row['email'],
        'address'       => $row['address'],
        'comment'       => $row['comment'],
        'items'         => $items,
        'total'         => (int) $row['total'],
        'status'        => $row['status'],
        'created_at'    => $row['created_at'],
    ];
}
