from fastapi import FastAPI
from .service import create_item, get_item

app = FastAPI()


@app.get("/items/{item_id}")
def read_item(item_id: int):
    return get_item(item_id)


@app.post("/items")
def add_item(name: str):
    return create_item(name)

