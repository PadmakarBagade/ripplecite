class Base:
    pass


class Item(Base):
    __tablename__ = "items"
    id: int
    name: str

