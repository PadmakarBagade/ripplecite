import os
from .models import Item


def get_item(item_id: int) -> Item:
    api_key = os.getenv("API_KEY")
    if api_key is None:
        return Item()
    return Item()


def create_item(name: str) -> Item:
    return Item()

