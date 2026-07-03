import urllib.request
import json

api_key = 'YOUR_API_KEY_HERE'
models = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'meta-llama/llama-4-scout-17b-16e-instruct', 'qwen/qwen3-32b', 'qwen/qwen3.6-27b']

for model in models:
    data = {
        'model': model,
        'messages': [{'role': 'user', 'content': [{'type': 'text', 'text': 'What is in this image?'}, {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='}}]}]
    }
    req = urllib.request.Request('https://api.groq.com/openai/v1/chat/completions', data=json.dumps(data).encode('utf-8'), headers={'Authorization': 'Bearer ' + api_key, 'Content-Type': 'application/json'})
    try:
        response = urllib.request.urlopen(req)
        print(f'{model}: SUCCESS')
    except Exception as e:
        print(f'{model}: FAILED ({e})')
