# 汉字转带声调拼音

一个基于 Flask、jieba 和 pypinyin 的汉字拼音转换工具，支持上下文分词、多音字读音展示、逐字复制和汉字释义查询。
单字释义来自 [汉典](https://www.zdic.net)。

## 功能

- 根据词语上下文生成带声调拼音
- 单字输入时展示全部候选读音
- 单字存在多个读音时提示“该字为多音字，找到 N 个读音”
- 提供完整拼音和逐字拼音结果
- 每个字符支持复制“字(音)”“拼音”“字+音”三种格式
- 支持按当前读音查询汉字释义
- 当前读音无对应释义时显示“未找到该读音释义”
- 支持最多 5000 个字符输入
- 提供健康检查接口，便于 Docker 部署监控

## 项目结构

```text
.
├── main.py                 # Flask 应用及接口
├── hanzi_to_pinyin.py      # 分词与拼音转换
├── get_definition.py       # 汉字释义请求与解析
├── requirements.txt        # Python 依赖
├── Dockerfile              # Gunicorn 生产镜像
├── compose.yaml            # 生产端口只绑定到宿主机回环地址
├── scripts/smoke_test.py   # 首页、健康及真实转换检查
├── templates/
│   └── index.html          # 页面模板
├── static/
│   ├── app.js              # 页面交互
│   ├── style.css           # 页面样式
│   └── favicon.png         # 网站图标
└── tests/
    └── test_app.py         # 接口测试
```

## 本地运行

本地开发使用 Conda。开发入口只监听本机，不用于生产。

```powershell
conda create -n hanzi-pinyin -c conda-forge python=3.12 "flask>=3,<4" "jieba>=0.42,<1" "pypinyin>=0.53,<1" "beautifulsoup4>=4.12,<5" "requests>=2.31,<3" pytest -y
conda activate hanzi-pinyin
python main.py
```

访问：<http://127.0.0.1:5000>

## 生产部署：Docker Compose + 宿主机 Nginx

容器内由非 root 的 Gunicorn 监听 5000；Compose 只发布宿主机的 `127.0.0.1:5000`。保留 Nginx 已有 HTTPS 和 `proxy_pass http://127.0.0.1:5000;`，不用开放云防火墙的 5000 端口。

### 并行验证（不停止旧容器）

先确认 15000 未被监听，且 Docker 有构建镜像所需的磁盘空间。在项目根目录执行：

```bash
PINYIN_IMAGE=flask-hanzi-pinyin:staged PINYIN_PORT=15000 \
  docker compose -p pinyin-stage up -d --build
python3 scripts/smoke_test.py http://127.0.0.1:15000
```

如果新进程尚未就绪，先看 `docker compose -p pinyin-stage logs --tail=50`，确认启动完成再复测。测试包含“银行行长”实际转换，不依赖外部释义网站。

### 切换生产

确认预演通过后，再确认是谁占用 5000。如果是通过 `docker run` 创建的旧容器，只停止该拼音容器，不删除它或镜像；不要停止 Feishu 或其他 Compose 项目。用刚验证过的同一镜像启动生产：

```bash
PINYIN_IMAGE=flask-hanzi-pinyin:staged docker compose -p pinyin-prod up -d --no-build
python3 scripts/smoke_test.py http://127.0.0.1:5000
python3 scripts/smoke_test.py https://pinyin.imaicool.com
```

确认正常后，清理预演容器：`docker compose -p pinyin-stage down`。生产日志：`docker compose -p pinyin-prod logs --tail=50`。如果切换失败，只停止新建的生产项目并排查；不要把旧调试容器重新对公网开放。

## API

### 拼音转换

```http
POST /pinyin
Content-Type: application/json
```

请求示例：

```json
{"text":"银行行长"}
```

返回示例：

```json
{
  "text": "银行行长",
  "result": [
    {"index": 1, "char": "银", "pinyin": "yín"},
    {"index": 2, "char": "行", "pinyin": "háng"},
    {"index": 3, "char": "行", "pinyin": "háng"},
    {"index": 4, "char": "长", "pinyin": "zhǎng"}
  ]
}
```

### 汉字释义

```http
POST /definition
Content-Type: application/json
```

请求示例：

```json
{"text":"行"}
```

释义来自外部汉典页面，因此容器必须能够访问互联网。外部请求失败时接口返回 `502`，未解析到释义时返回 `404`。

## 测试

```powershell
conda activate hanzi-pinyin
python -m pytest -q
```

## 常见部署问题

### 容器提示找不到本地模块

请从项目根目录构建镜像，并确认 `main.py`、`hanzi_to_pinyin.py` 和 `get_definition.py` 均已复制到 `/app`：

```bash
docker compose -p pinyin-prod exec pinyin ls -la /app
```

### 页面与本地版本不一致

重新构建镜像并使用 `Ctrl + F5` 强制刷新浏览器。如果使用 Nginx 或 CDN，还需要清除静态资源缓存。

### 释义查询失败

在容器中检查汉典网站的网络连通性：

```bash
docker compose -p pinyin-prod exec pinyin python -c "import requests; print(requests.get('https://www.zdic.net/hans/行', timeout=10).status_code)"
```

### demo网站

[demo网站](https://pinyin.imaicool.com)

