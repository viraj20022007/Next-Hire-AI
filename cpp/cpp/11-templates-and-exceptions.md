# Templates and Exceptions

Templates support generic programming.

```cpp
template <typename T>
T add(T a, T b) {
    return a + b;
}
```

Exception handling uses:
```cpp
try {
    // code
}
catch (const std::exception& e) {
    // handling
}
```

`throw` signals an exception and `catch` handles it.
