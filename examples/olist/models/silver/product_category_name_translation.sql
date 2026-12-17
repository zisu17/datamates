select
    product_category_name,
    product_category_name_english
from {{ source('bronze', 'bronze_product_category_name_translation') }}
