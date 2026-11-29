<?php
declare(strict_types=1);

const RELOOP_UPSTREAM = 'https://lynx-7232.portbuddy.dev';
const MAX_REQUEST_BYTES = 131072;

function fail(int $status, string $message): never {
    http_response_code($status);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    echo $message;
    exit;
}

$method = $_SERVER['REQUEST_METHOD'] ?? '';
$uri = $_SERVER['REQUEST_URI'] ?? '';
if (preg_match('/^\/\.well-known\/acme-challenge\/([A-Za-z0-9_-]+)(?:\?.*)?$/D', $uri, $challenge)) {
    $uri = '/_reloop-acme/' . $challenge[1];
}
if (!in_array($method, ['GET', 'HEAD', 'POST', 'PUT'], true)) {
    header('Allow: GET, HEAD, POST, PUT');
    fail(405, 'Метод не поддерживается.');
}
if ($uri === '' || $uri[0] !== '/' || str_starts_with($uri, '//') || preg_match('/[\x00-\x20\x7F]/', $uri)) {
    fail(400, 'Неверный адрес запроса.');
}

$requestHeaders = [];
foreach (['CONTENT_TYPE' => 'Content-Type', 'HTTP_X_TELEGRAM_INIT_DATA' => 'X-Telegram-Init-Data',
    'HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN' => 'X-Telegram-Bot-Api-Secret-Token'] as $key => $header) {
    $value = $_SERVER[$key] ?? '';
    if ($value !== '' && !preg_match('/[\r\n]/', $value)) {
        $requestHeaders[] = $header . ': ' . $value;
    }
}
$session = $_COOKIE['reloop_demo'] ?? '';
if (is_string($session) && preg_match('/^[a-f0-9]{48}$/D', $session)) {
    $requestHeaders[] = 'Cookie: reloop_demo=' . $session;
}

if (!function_exists('curl_init')) {
    fail(503, 'На шлюзе недоступен модуль PHP cURL.');
}

$responseHeaders = [];
$curl = curl_init(RELOOP_UPSTREAM . $uri);
curl_setopt_array($curl, [
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_NOBODY => $method === 'HEAD',
    CURLOPT_HTTPHEADER => $requestHeaders,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_ENCODING => '',
    CURLOPT_CONNECTTIMEOUT => 4,
    CURLOPT_TIMEOUT => 15,
    CURLOPT_HEADERFUNCTION => function ($handle, string $line) use (&$responseHeaders): int {
        if (str_starts_with($line, 'HTTP/')) {
            $responseHeaders = [];
        } elseif (str_contains($line, ':')) {
            [$name, $value] = array_map('trim', explode(':', $line, 2));
            $name = strtolower($name);
            if (in_array($name, ['content-type', 'cache-control', 'content-security-policy', 'referrer-policy', 'x-content-type-options'], true)
                || ($name === 'set-cookie' && str_starts_with($value, 'reloop_demo='))) {
                $responseHeaders[] = [$name, $value];
            }
        }
        return strlen($line);
    },
]);

if ($method === 'POST' || $method === 'PUT') {
    $body = file_get_contents('php://input', false, null, 0, MAX_REQUEST_BYTES + 1);
    if ($body === false) {
        fail(400, 'Не удалось прочитать запрос.');
    }
    if (strlen($body) > MAX_REQUEST_BYTES) {
        fail(413, 'Тело запроса превышает 128 КБ.');
    }
    curl_setopt($curl, CURLOPT_POSTFIELDS, $body);
}

$body = curl_exec($curl);
$status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
if ($body === false || $status < 200 || $status >= 600) {
    fail(502, 'ReLoop AI временно недоступен.');
}

http_response_code($status);
foreach ($responseHeaders as [$name, $value]) {
    header($name . ': ' . $value, $name !== 'set-cookie');
}
if ($method !== 'HEAD') {
    echo $body;
}
