package com.meridian.catalog;

import jakarta.persistence.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;

@SpringBootApplication
public class CatalogApplication {
    public static void main(String[] args) {
        SpringApplication.run(CatalogApplication.class, args);
    }
}

@Entity
@Table(name = "products", schema = "catalog")
class Product {
    @Id
    @Column(length = 40, nullable = false)
    private String sku;

    @Column(length = 180, nullable = false)
    private String name;

    @Column(length = 80, nullable = false)
    private String category;

    @Column(name = "unit_price_cents", nullable = false)
    private Integer unitPriceCents;

    @Column(length = 3, nullable = false)
    private String currency = "USD";

    @Column(name = "warehouse_zone", length = 32, nullable = false)
    private String warehouseZone = "US-EAST-A1";

    @Column(nullable = false)
    private boolean active = true;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    public String getSku() { return sku; }
    public void setSku(String sku) { this.sku = sku; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getCategory() { return category; }
    public void setCategory(String category) { this.category = category; }
    public Integer getUnitPriceCents() { return unitPriceCents; }
    public void setUnitPriceCents(Integer unitPriceCents) { this.unitPriceCents = unitPriceCents; }
    public String getCurrency() { return currency; }
    public void setCurrency(String currency) { this.currency = currency; }
    public String getWarehouseZone() { return warehouseZone; }
    public void setWarehouseZone(String warehouseZone) { this.warehouseZone = warehouseZone; }
    public boolean isActive() { return active; }
    public void setActive(boolean active) { this.active = active; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}

interface ProductRepository extends JpaRepository<Product, String> {
    List<Product> findByCategoryIgnoreCaseOrderByNameAsc(String category);
    List<Product> findAllByOrderByNameAsc();
}

record CreateProductRequest(
    @NotBlank @Pattern(regexp = "^[A-Z0-9-]{4,40}$") String sku,
    @NotBlank @Size(min = 3, max = 180) String name,
    @NotBlank @Size(min = 2, max = 80) String category,
    @NotNull @Min(100) @Max(100_000_000) Integer unitPriceCents,
    @NotBlank @Size(max = 32) String warehouseZone
) {}

@RestController
@RequestMapping("/api/catalog/products")
class CatalogController {
    private final ProductRepository repository;

    CatalogController(ProductRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<Product> list(@RequestParam(required = false) String category) {
        if (category != null && !category.isBlank()) {
            return repository.findByCategoryIgnoreCaseOrderByNameAsc(category.trim());
        }
        return repository.findAllByOrderByNameAsc();
    }

    @GetMapping("/{sku}")
    public Product getBySku(@PathVariable String sku) {
        return repository.findById(sku.toUpperCase())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
    }

    @PostMapping
    public ResponseEntity<Product> create(@Valid @RequestBody CreateProductRequest req) {
        String normalizedSku = req.sku().trim().toUpperCase();
        if (repository.existsById(normalizedSku)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "SKU already exists");
        }
        Product product = new Product();
        product.setSku(normalizedSku);
        product.setName(req.name().trim());
        product.setCategory(req.category().trim());
        product.setUnitPriceCents(req.unitPriceCents());
        product.setWarehouseZone(req.warehouseZone().trim());
        product.setUpdatedAt(Instant.now());
        return ResponseEntity.status(HttpStatus.CREATED).body(repository.save(product));
    }
}
