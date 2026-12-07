# Local Providers Configuration / Cấu hình Provider nội bộ

[English](#english) | [Tiếng Việt](#tiếng-việt)

---

## English

### Clean-Slate Local-Only Provider Architecture

CodeVista is built with a **clean-slate, local-only provider architecture** designed for air-gapped and internal-network environments:

- **Zero cloud / OpenLLM providers:** All ~35 upstream cloud and hosted OpenLLM providers (OpenAI, Anthropic, Google, AWS Bedrock, Azure, OpenRouter, etc.) have been completely removed.
- **No `models.dev` catalog:** The bundled 9.8 MB `models.dev` external catalog and all remote catalog fetches have been removed.
- **Zero idle localhost probing:** CodeVista performs **no** background port scanning or idle localhost probing on startup. Built-in local adapters (`ollama`, `vllm`, `lmstudio`) remain inactive until you explicitly configure their `settings.baseURL` in `codevista.json` or `codevista.jsonc`.
- **Strict egress guard:** Outbound HTTP/HTTPS requests are restricted to loopback (`127.0.0.1`, `::1`, `localhost`) by default. Internal LAN gateways or private subnets must be explicitly allowlisted via `network.allowedHosts` or `CODEVISTA_ALLOWED_HOSTS`.

---

### Configuration Examples (`codevista.json` / `codevista.jsonc`)

Place your configuration in `~/.config/codevista/codevista.json` (user-global) or `./codevista.json` / `./codevista.jsonc` (project-local).

#### 1. Generic OpenAI-Compatible Local/Internal Server

Use `@codevista/ai/providers/openai-compatible` for any OpenAI Chat Completions (`/v1/chat/completions`) compatible server (e.g., `llama.cpp` server, LocalAI, TGI, SGLang, or an internal gateway).

```jsonc
{
  "$schema": "https://codevista.local/schema/config.json",
  "default_model": "local-openai/qwen2.5-coder-32b-instruct",
  "providers": {
    "local-openai": {
      "npm": "@codevista/ai/providers/openai-compatible",
      "name": "Internal OpenAI-Compatible Server",
      "settings": {
        "baseURL": "http://127.0.0.1:8080/v1",
        "apiKey": "{env:LOCAL_LLM_API_KEY}"
      },
      "models": {
        "qwen2.5-coder-32b-instruct": {
          "name": "Qwen 2.5 Coder 32B Instruct",
          "context_window": 32768,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

#### 2. OpenAI Responses API

Use `@codevista/ai/providers/openai-compatible-responses` for internal servers implementing the OpenAI Responses API (`/v1/responses`).

```jsonc
{
  "default_model": "internal-responses/gpt-oss-120b",
  "providers": {
    "internal-responses": {
      "npm": "@codevista/ai/providers/openai-compatible-responses",
      "name": "Internal Responses API Server",
      "settings": {
        "baseURL": "http://127.0.0.1:8090/v1",
        "apiKey": "{env:RESPONSES_API_KEY}"
      },
      "models": {
        "gpt-oss-120b": {
          "name": "GPT-OSS 120B (Responses)",
          "context_window": 131072,
          "max_output_tokens": 16384,
          "reasoning_field": "reasoning_content",
          "max_tokens_field": "max_output_tokens",
          "capabilities": {
            "tools": true,
            "media_input": true
          }
        }
      }
    }
  }
}
```

#### 3. Anthropic-Compatible Internal Proxy

Use `@codevista/ai/providers/anthropic-compatible` for internal proxies or gateways exposing the Anthropic Messages API (`/v1/messages`).

```jsonc
{
  "default_model": "internal-anthropic/claude-proxy-sonnet",
  "providers": {
    "internal-anthropic": {
      "npm": "@codevista/ai/providers/anthropic-compatible",
      "name": "Internal Anthropic-Compatible Proxy",
      "settings": {
        "baseURL": "http://127.0.0.1:8081/v1",
        "apiKey": "{env:INTERNAL_PROXY_TOKEN}"
      },
      "models": {
        "claude-proxy-sonnet": {
          "name": "Internal Proxy Sonnet",
          "context_window": 200000,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": true
          }
        }
      }
    }
  }
}
```

#### 4. Opt-in Ollama

The built-in `ollama` provider is **disabled by default** and activates **only** when `providers.ollama.settings.baseURL` is explicitly set.

```jsonc
{
  "default_model": "ollama/qwen2.5-coder:14b",
  "providers": {
    "ollama": {
      "settings": {
        "baseURL": "http://127.0.0.1:11434/v1"
      },
      "models": {
        "qwen2.5-coder:14b": {
          "name": "Qwen 2.5 Coder 14B (Ollama)",
          "context_window": 32768,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

#### 5. Opt-in vLLM

Activates only when `providers.vllm.settings.baseURL` is explicitly configured.

```jsonc
{
  "default_model": "vllm/Qwen/Qwen2.5-Coder-32B-Instruct",
  "providers": {
    "vllm": {
      "settings": {
        "baseURL": "http://127.0.0.1:8000/v1",
        "apiKey": "{env:VLLM_API_KEY}"
      },
      "models": {
        "Qwen/Qwen2.5-Coder-32B-Instruct": {
          "name": "Qwen 2.5 Coder 32B (vLLM)",
          "context_window": 65536,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

#### 6. Opt-in LM Studio

Activates only when `providers.lmstudio.settings.baseURL` is explicitly configured.

```jsonc
{
  "default_model": "lmstudio/deepseek-r1-distill-qwen-32b",
  "providers": {
    "lmstudio": {
      "settings": {
        "baseURL": "http://127.0.0.1:1234/v1"
      },
      "models": {
        "deepseek-r1-distill-qwen-32b": {
          "name": "DeepSeek R1 Distill Qwen 32B (LM Studio)",
          "context_window": 32768,
          "max_output_tokens": 8192,
          "reasoning_field": "reasoning_content",
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

#### 7. Internal LAN LiteLLM Gateway + CIDR Allowlist + mTLS

To reach an internal LAN LiteLLM gateway over HTTPS with mutual TLS (mTLS), add the gateway's hostname or subnet CIDR to `network.allowedHosts` (or set `CODEVISTA_ALLOWED_HOSTS`) and configure `settings.tls`.

```jsonc
{
  "network": {
    "allowedHosts": [
      "10.20.0.0/16",
      "192.168.100.50",
      "llm-gateway.corp.internal"
    ]
  },
  "default_model": "lan-litellm/coder-large",
  "providers": {
    "lan-litellm": {
      "npm": "@codevista/ai/providers/openai-compatible",
      "name": "Corporate LiteLLM Gateway",
      "settings": {
        "baseURL": "https://llm-gateway.corp.internal:8443/v1",
        "apiKey": "{env:LITELLM_VIRTUAL_KEY}",
        "tls": {
          "ca": "/etc/codevista/certs/corp-ca.pem",
          "cert": "/etc/codevista/certs/client.crt",
          "key": "/etc/codevista/certs/client.key"
        }
      },
      "models": {
        "coder-large": {
          "name": "Corporate Coder Large",
          "context_window": 65536,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

You can also pass the allowlist via environment variable (comma-separated):

```bash
export CODEVISTA_ALLOWED_HOSTS="10.20.0.0/16,192.168.100.50,llm-gateway.corp.internal"
```

#### 8. Optional Offline Local Model Catalog JSON (`CODEVISTA_MODELS_PATH`)

To share a curated model catalog across a team in an air-gapped environment without repeating `models` definitions in every `codevista.json`, point `CODEVISTA_MODELS_PATH` to a local JSON file:

```bash
export CODEVISTA_MODELS_PATH="/etc/codevista/models.json"
```

Example `/etc/codevista/models.json`:

```json
{
  "providers": {
    "vllm": {
      "models": {
        "Qwen/Qwen2.5-Coder-32B-Instruct": {
          "name": "Qwen 2.5 Coder 32B Instruct",
          "context_window": 65536,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        },
        "deepseek-ai/DeepSeek-R1-Distill-Qwen-32B": {
          "name": "DeepSeek R1 Distill Qwen 32B",
          "context_window": 32768,
          "max_output_tokens": 8192,
          "reasoning_field": "reasoning_content",
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

---

### Tool-Calling & Model Compatibility Notes

Local inference engines vary in how they expose tool calls, reasoning tokens, max-token parameters, and multimodal inputs. Configure these per-model fields as needed:

| Field | Values / Example | Purpose |
| --- | --- | --- |
| `capabilities.tools` | `true` / `false` | Enables native function/tool calling. Set `false` for base or instruct models whose serving engine does not support OpenAI/Anthropic tool schemas (e.g., vLLM without `--enable-auto-tool-choice`). |
| `reasoning_field` | `"reasoning_content"`, `"reasoning"` | Specifies the JSON field name used by the backend to stream chain-of-thought / reasoning tokens (common with DeepSeek-R1, QwQ, and vLLM `--reasoning-parser`). |
| `max_tokens_field` | `"max_tokens"`, `"max_completion_tokens"`, `"max_output_tokens"` | Overrides the request parameter name sent for output token limits when a server rejects the default `max_tokens` key. |
| `media_input` | `true` / `false` (under `capabilities`) | Declares whether the model accepts image/multimodal attachments. Keep `false` for text-only coding models to prevent server-side 400 errors. |

---

## Tiếng Việt

### Kiến trúc Provider nội bộ tinh gọn (Clean-Slate Local-Only)

CodeVista được xây dựng theo kiến trúc **chỉ chạy nội bộ (local-only)** dành cho môi trường cách ly mạng (air-gapped) và mạng nội bộ doanh nghiệp:

- **Loại bỏ hoàn toàn provider đám mây / OpenLLM:** Toàn bộ ~35 provider đám mây và OpenLLM từ upstream (OpenAI, Anthropic, Google, AWS Bedrock, Azure, OpenRouter, v.v.) đã được gỡ bỏ hoàn toàn.
- **Không còn danh mục `models.dev`:** Tệp danh mục ngoài `models.dev` (9,8 MB) và mọi cơ chế tải danh mục từ Internet đều đã bị loại bỏ.
- **Không tự động dò cổng localhost khi nhàn rỗi:** CodeVista **không** quét cổng nền hay tự thăm dò localhost lúc khởi động. Các adapter nội bộ tích hợp sẵn (`ollama`, `vllm`, `lmstudio`) ở trạng thái tắt và chỉ kích hoạt khi bạn khai báo tường minh `settings.baseURL` trong `codevista.json` hoặc `codevista.jsonc`.
- **Chặn lưu lượng ra ngoài (Egress Guard):** Mặc định mọi kết nối HTTP/HTTPS chỉ được phép tới loopback (`127.0.0.1`, `::1`, `localhost`). Để gọi tới máy chủ LLM trong mạng LAN nội bộ, bạn phải khai báo tường minh trong `network.allowedHosts` hoặc biến môi trường `CODEVISTA_ALLOWED_HOSTS`.

---

### Ví dụ cấu hình (`codevista.json` / `codevista.jsonc`)

Đặt tệp cấu hình tại `~/.config/codevista/codevista.json` (cấu hình toàn cục theo người dùng) hoặc `./codevista.json` / `./codevista.jsonc` (theo từng dự án).

#### 1. Máy chủ tương thích OpenAI nội bộ (`openai-compatible`)

Dùng `@codevista/ai/providers/openai-compatible` cho mọi máy chủ hỗ trợ OpenAI Chat Completions (`/v1/chat/completions`) như `llama.cpp` server, LocalAI, TGI, SGLang hoặc gateway nội bộ.

```jsonc
{
  "$schema": "https://codevista.local/schema/config.json",
  "default_model": "local-openai/qwen2.5-coder-32b-instruct",
  "providers": {
    "local-openai": {
      "npm": "@codevista/ai/providers/openai-compatible",
      "name": "Máy chủ OpenAI-Compatible nội bộ",
      "settings": {
        "baseURL": "http://127.0.0.1:8080/v1",
        "apiKey": "{env:LOCAL_LLM_API_KEY}"
      },
      "models": {
        "qwen2.5-coder-32b-instruct": {
          "name": "Qwen 2.5 Coder 32B Instruct",
          "context_window": 32768,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

#### 2. OpenAI Responses API (`openai-compatible-responses`)

Dùng `@codevista/ai/providers/openai-compatible-responses` cho các máy chủ nội bộ triển khai chuẩn OpenAI Responses API (`/v1/responses`).

```jsonc
{
  "default_model": "internal-responses/gpt-oss-120b",
  "providers": {
    "internal-responses": {
      "npm": "@codevista/ai/providers/openai-compatible-responses",
      "name": "Máy chủ Responses API nội bộ",
      "settings": {
        "baseURL": "http://127.0.0.1:8090/v1",
        "apiKey": "{env:RESPONSES_API_KEY}"
      },
      "models": {
        "gpt-oss-120b": {
          "name": "GPT-OSS 120B (Responses)",
          "context_window": 131072,
          "max_output_tokens": 16384,
          "reasoning_field": "reasoning_content",
          "max_tokens_field": "max_output_tokens",
          "capabilities": {
            "tools": true,
            "media_input": true
          }
        }
      }
    }
  }
}
```

#### 3. Proxy nội bộ tương thích Anthropic (`anthropic-compatible`)

Dùng `@codevista/ai/providers/anthropic-compatible` cho các proxy/gateway nội bộ cung cấp Anthropic Messages API (`/v1/messages`).

```jsonc
{
  "default_model": "internal-anthropic/claude-proxy-sonnet",
  "providers": {
    "internal-anthropic": {
      "npm": "@codevista/ai/providers/anthropic-compatible",
      "name": "Proxy Anthropic-Compatible nội bộ",
      "settings": {
        "baseURL": "http://127.0.0.1:8081/v1",
        "apiKey": "{env:INTERNAL_PROXY_TOKEN}"
      },
      "models": {
        "claude-proxy-sonnet": {
          "name": "Internal Proxy Sonnet",
          "context_window": 200000,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": true
          }
        }
      }
    }
  }
}
```

#### 4. Ollama (kích hoạt thủ công / opt-in)

Provider `ollama` **mặc định tắt** và **chỉ kích hoạt** khi bạn cấu hình tường minh `providers.ollama.settings.baseURL`.

```jsonc
{
  "default_model": "ollama/qwen2.5-coder:14b",
  "providers": {
    "ollama": {
      "settings": {
        "baseURL": "http://127.0.0.1:11434/v1"
      },
      "models": {
        "qwen2.5-coder:14b": {
          "name": "Qwen 2.5 Coder 14B (Ollama)",
          "context_window": 32768,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

#### 5. vLLM (kích hoạt thủ công / opt-in)

Chỉ kích hoạt khi `providers.vllm.settings.baseURL` được khai báo tường minh.

```jsonc
{
  "default_model": "vllm/Qwen/Qwen2.5-Coder-32B-Instruct",
  "providers": {
    "vllm": {
      "settings": {
        "baseURL": "http://127.0.0.1:8000/v1",
        "apiKey": "{env:VLLM_API_KEY}"
      },
      "models": {
        "Qwen/Qwen2.5-Coder-32B-Instruct": {
          "name": "Qwen 2.5 Coder 32B (vLLM)",
          "context_window": 65536,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

#### 6. LM Studio (kích hoạt thủ công / opt-in)

Chỉ kích hoạt khi `providers.lmstudio.settings.baseURL` được khai báo tường minh.

```jsonc
{
  "default_model": "lmstudio/deepseek-r1-distill-qwen-32b",
  "providers": {
    "lmstudio": {
      "settings": {
        "baseURL": "http://127.0.0.1:1234/v1"
      },
      "models": {
        "deepseek-r1-distill-qwen-32b": {
          "name": "DeepSeek R1 Distill Qwen 32B (LM Studio)",
          "context_window": 32768,
          "max_output_tokens": 8192,
          "reasoning_field": "reasoning_content",
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

#### 7. LiteLLM Gateway trong mạng LAN + Danh sách CIDR + mTLS

Để kết nối tới LiteLLM Gateway nội bộ qua HTTPS có xác thực chứng chỉ hai chiều (mTLS), hãy thêm dải IP CIDR hoặc tên miền nội bộ vào `network.allowedHosts` (hoặc `CODEVISTA_ALLOWED_HOSTS`) và khai báo `settings.tls`:

```jsonc
{
  "network": {
    "allowedHosts": [
      "10.20.0.0/16",
      "192.168.100.50",
      "llm-gateway.corp.internal"
    ]
  },
  "default_model": "lan-litellm/coder-large",
  "providers": {
    "lan-litellm": {
      "npm": "@codevista/ai/providers/openai-compatible",
      "name": "LiteLLM Gateway nội bộ",
      "settings": {
        "baseURL": "https://llm-gateway.corp.internal:8443/v1",
        "apiKey": "{env:LITELLM_VIRTUAL_KEY}",
        "tls": {
          "ca": "/etc/codevista/certs/corp-ca.pem",
          "cert": "/etc/codevista/certs/client.crt",
          "key": "/etc/codevista/certs/client.key"
        }
      },
      "models": {
        "coder-large": {
          "name": "Corporate Coder Large",
          "context_window": 65536,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

Hoặc cấu hình qua biến môi trường (phân tách bằng dấu phẩy):

```bash
export CODEVISTA_ALLOWED_HOSTS="10.20.0.0/16,192.168.100.50,llm-gateway.corp.internal"
```

#### 8. Tệp danh mục mô hình offline tùy chọn (`CODEVISTA_MODELS_PATH`)

Để dùng chung danh sách mô hình nội bộ cho cả nhóm trong môi trường offline mà không cần lặp lại khối `models` trong từng tệp `codevista.json`, hãy trỏ `CODEVISTA_MODELS_PATH` tới một tệp JSON cục bộ:

```bash
export CODEVISTA_MODELS_PATH="/etc/codevista/models.json"
```

Ví dụ `/etc/codevista/models.json`:

```json
{
  "providers": {
    "vllm": {
      "models": {
        "Qwen/Qwen2.5-Coder-32B-Instruct": {
          "name": "Qwen 2.5 Coder 32B Instruct",
          "context_window": 65536,
          "max_output_tokens": 8192,
          "capabilities": {
            "tools": true,
            "media_input": false
          }
        }
      }
    }
  }
}
```

---

### Lưu ý tương thích gọi công cụ (Tool-Calling) và mô hình

Các engine suy luận nội bộ có sự khác biệt về cách trả về tool calls, reasoning tokens, giới hạn token đầu ra và dữ liệu đa phương tiện. Hãy cấu hình các trường sau cho từng mô hình khi cần:

| Trường | Giá trị / Ví dụ | Ý nghĩa |
| --- | --- | --- |
| `capabilities.tools` | `true` / `false` | Bật/tắt gọi hàm/công cụ chuẩn. Đặt `false` nếu mô hình hoặc máy chủ chưa hỗ trợ tool schema (ví dụ vLLM chưa bật `--enable-auto-tool-choice`). |
| `reasoning_field` | `"reasoning_content"`, `"reasoning"` | Tên trường JSON chứa luồng suy luận (chain-of-thought) mà backend trả về (thường gặp ở DeepSeek-R1, QwQ hoặc vLLM với `--reasoning-parser`). |
| `max_tokens_field` | `"max_tokens"`, `"max_completion_tokens"`, `"max_output_tokens"` | Đổi tên tham số giới hạn token đầu ra khi máy chủ từ chối trường `max_tokens` mặc định. |
| `media_input` | `true` / `false` (trong `capabilities`) | Khai báo mô hình có hỗ trợ đầu vào hình ảnh/đa phương tiện hay không. Giữ `false` với các mô hình chỉ xử lý văn bản để tránh lỗi HTTP 400. |
