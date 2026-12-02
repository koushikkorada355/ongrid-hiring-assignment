FROM python:3.11-slim
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt cryptography

COPY . .

EXPOSE 5001

# Wait for MySQL then start Flask
CMD ["sh", "-c", "python -c \"import socket,time,os;h=os.getenv('MYSQL_HOST','mysql');p=int(os.getenv('MYSQL_PORT','3306'));\nfor i in range(60):\n try:\n  s=socket.create_connection((h,p),timeout=2);s.close();print('mysql ready');break\n except Exception as e:\n  print(f'waiting mysql {h}:{p} ({i})');time.sleep(2)\n\" && python app.py"]
