# Pointers and References

A pointer stores an address.

```cpp
int x = 10;
int *p = &x;
cout << *p;
```

- `&x` obtains an address.
- `*p` dereferences a pointer.
- `nullptr` represents a null pointer.

A reference is an alias:

```cpp
int x = 10;
int &r = x;
```
