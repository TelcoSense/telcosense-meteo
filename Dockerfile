FROM python:3.13-slim-bookworm
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY backend/requirements.txt backend/
RUN pip install --no-cache-dir -r backend/requirements.txt && pip check
COPY backend/*.py backend/SUNRISE-LICENSE.txt backend/
COPY frontend-rewrite/ frontend-rewrite/
USER 10001:10001
EXPOSE 8080
CMD ["python", "-m", "backend.app"]
