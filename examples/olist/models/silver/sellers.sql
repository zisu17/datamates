select
    seller_id,
    cast(seller_zip_code_prefix as int) as seller_zip_code_prefix,
    seller_city,
    seller_state
from {{ source('bronze', 'bronze_sellers') }}
