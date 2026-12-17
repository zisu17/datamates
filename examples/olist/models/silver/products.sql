select
    product_id,
    product_category_name,
    -- 컬럼 이름의 오타(lenght)는 원본 그대로 둔다.
    cast(product_name_lenght as double) as product_name_lenght,
    cast(product_description_lenght as double) as product_description_lenght,
    cast(product_photos_qty as double) as product_photos_qty,
    cast(product_weight_g as double) as product_weight_g,
    cast(product_length_cm as double) as product_length_cm,
    cast(product_height_cm as double) as product_height_cm,
    cast(product_width_cm as double) as product_width_cm
from {{ source('bronze', 'bronze_products') }}
